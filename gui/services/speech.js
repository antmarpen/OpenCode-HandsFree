const { chunk, plainText } = require("../lib/text");
const { errorForLog } = require("../lib/errors");
const { safeURL } = require("../lib/urls");
const { speakCloud } = require("./speech-cloud");

/** Characters per spoken chunk: short enough to stop quickly, long enough to sound natural. */
const CHUNK_SIZE = 600;
/** How quiet the reply gets while the user talks over it: audible, but not covering. */
const DUCKED_VOLUME = 0.3;

function clampRate(rate) {
    if (!Number.isFinite(rate) || rate <= 0) return 1;
    return Math.min(4, Math.max(0.25, rate));
}

/**
 * Speaks text chunks one after another. Local speech uses the host's OS synthesizer; cloud speech
 * fetches bytes and hands them straight to the host player (`PlayBytesAsync`), never writing an
 * intermediate file in the plugin. One block is claimed across windows via the app half so two
 * windows never read the same reply.
 *
 * Pending: the host Audio service has no output-device listing or sink selection yet. When
 * `Audio.ListOutputDevicesAsync` / a `deviceId` play option lands upstream, re-add the output
 * device setting and pass the selected sink here.
 *
 * Pending: the host Audio service has no live volume control yet. `duck`/`restore` use the
 * standard `Audio.SetVolume` method when the library exposes it; until then they fall back
 * to pausing and resuming the active cloud clip. When the host exposes `SetVolume`, delete
 * the fallback branch and keep `SetVolume` as the only ducking path.
 */
function createSpeech(rt, credentials) {
    let generation = 0;
    let queue = Promise.resolve();
    let speaking = false;
    let lastError = "";
    let hushed = "";
    let currentID = "";
    let volume = 1;
    /** Active cloud clip, so the temporary pause fallback does not touch a stale clip. */
    let activeClip = null;

    /** Runtime check until the host type declarations include `Audio.SetVolume`. */
    function hasLiveVolume() {
        const audio = /** @type {any} */ (rt.Audio);
        return typeof audio.SetVolume === "function";
    }

    function setLiveVolume(value) {
        volume = Math.max(0, Math.min(1, value));
        if (!hasLiveVolume()) return;
        try {
            /** @type {any} */ (rt.Audio).SetVolume(volume);
        } catch {}
    }

    function setSpeaking(value) {
        if (speaking === value) return;
        speaking = value;
        rt.refresh();
    }

    async function perform(text, id, ticket) {
        const clean = plainText(text);
        if (!clean) return;

        currentID = id;
        setSpeaking(true);
        try {
            const settings = rt.settings.get();
            const parts = chunk(clean, CHUNK_SIZE);
            if (settings.outputEngine === "local") {
                if (!settings.speak.localEnabled) {
                    throw new Error(rt.I18n.T("error.localSpeechDisabled"));
                }
                const rate = clampRate(Number(settings.speak.localRate));
                const voice = settings.speak.localVoice.trim() || undefined;
                for (const part of parts) {
                    if (ticket !== generation) return;
                    const completed = await rt.Audio.SpeakAsync(part, { voice, rate });
                    if (ticket !== generation) return;
                    if (!completed) return;
                }
                return;
            }

            const resolved = await credentials.resolve("speak", settings.speak.provider || undefined);
            if (!resolved.key) throw new Error(rt.I18n.T("error.providerNoKey"));
            const url = resolved.baseURL || settings.speak.cloudURL;
            rt.Console.Log(
                `voice: speaking provider=${settings.speak.provider || "manual"} url=${safeURL(url)}`
            );
            for (const [index, part] of parts.entries()) {
                if (ticket !== generation) return;
                const spoken = await speakCloud(
                    rt,
                    {
                        text: part,
                        url,
                        model: settings.speak.cloudModel,
                        voice: settings.speak.cloudVoice,
                        format: settings.speak.format,
                    },
                    resolved.key
                );
                if (ticket !== generation) return;
                const clip = { paused: false };
                activeClip = clip;
                let completed = false;
                try {
                    const playback = rt.Audio.PlayBytesAsync(spoken.bytes, spoken.mime, {
                        volume: hasLiveVolume() ? volume : 1,
                    });
                    // TEMPORARY FALLBACK: the host has no live volume yet. Pause the clip
                    // instead of lowering it; switch to `Audio.SetVolume` once exposed.
                    if (!hasLiveVolume() && volume < 1) {
                        clip.paused = true;
                        rt.Audio.Pause();
                    }
                    completed = await playback;
                } finally {
                    if (activeClip === clip) activeClip = null;
                }
                if (ticket !== generation) return;
                if (!completed) return;
                if (index + 1 < parts.length) {
                    // Yield between chunks so stop and barge-in can take effect.
                    await task.wait(0);
                }
            }
        } catch (error) {
            if (ticket !== generation) return;
            const failure = errorForLog(error);
            if (failure === lastError) return;
            lastError = failure;
            rt.Toast.Error(rt.I18n.T("status.speakFailed"), failure);
        } finally {
            if (ticket === generation) {
                currentID = "";
                setSpeaking(false);
            }
        }
    }

    function speak(text, id) {
        if (hushed && id.startsWith(hushed)) {
            return Promise.resolve();
        }
        if (hushed) hushed = "";
        if (!rt.claim(id)) {
            return Promise.resolve();
        }
        const ticket = generation;
        const job = queue.then(() => (ticket === generation ? perform(text, id, ticket) : undefined));
        queue = job.catch(() => {});
        return job;
    }

    /** Lowers the reply while the user talks, so it does not cover their voice. */
    function duck() {
        volume = DUCKED_VOLUME;
        if (hasLiveVolume()) {
            setLiveVolume(DUCKED_VOLUME);
            return;
        }
        // TEMPORARY FALLBACK: pause/resume until the host exposes `Audio.SetVolume`.
        if (activeClip && !activeClip.paused) {
            activeClip.paused = true;
            rt.Audio.Pause();
        }
    }

    /** Puts the reply back to its volume, when the sound was a cough. */
    function restore() {
        volume = 1;
        if (hasLiveVolume()) {
            setLiveVolume(1);
            return;
        }
        // TEMPORARY FALLBACK: resume a clip paused by `duck` until live volume exists.
        const clip = activeClip;
        if (clip && clip.paused) {
            clip.paused = false;
            rt.Audio.Resume();
        }
    }

    function cancel() {
        generation++;
        queue = Promise.resolve();
        if (currentID) {
            const cut = currentID.lastIndexOf(":");
            hushed = cut > 0 ? currentID.slice(0, cut) : currentID;
        }
        lastError = "";
        currentID = "";
        volume = 1;
        activeClip = null;
        rt.Audio.Stop();
        rt.Audio.StopSpeaking();
        setSpeaking(false);
    }

    return {
        speak,
        speaking: () => speaking,
        duck,
        restore,
        cancel,
    };
}

module.exports = { createSpeech };
