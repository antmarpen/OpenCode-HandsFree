const { chunk, plainText } = require("../lib/text");
const { errorForLog } = require("../lib/errors");
const { safeURL } = require("../lib/urls");
const { normalizeCloudSpeed, normalizeLocalRate } = require("../lib/speech-options");
const { speakCloud } = require("./speech-cloud");
const { decodeBase64 } = require("../lib/base64");

/** Characters per spoken chunk: short enough to stop quickly, long enough to sound natural. */
const CHUNK_SIZE = 600;
/** First chunk is smaller so playback starts sooner while later chunks are prepared. */
const FIRST_CHUNK_SIZE = 180;
/** Fast mode: tiny first chunk and a rate multiplier on top of the configured rate. */
const FAST_FIRST_CHUNK_SIZE = 60;
const FAST_RATE_MULTIPLIER = 1.35;
/** Seconds a local TTS command may take per chunk before it is treated as failed. */
const LOCAL_COMMAND_TIMEOUT_SECONDS = 120;

/** Splits text for speech, keeping the first chunk short to cut time-to-first-audio. */
function speechParts(clean, fastMode) {
    const firstSize = fastMode ? FAST_FIRST_CHUNK_SIZE : FIRST_CHUNK_SIZE;
    const parts = chunk(clean, CHUNK_SIZE);
    if (parts.length === 0 || parts[0].length <= firstSize) return parts;
    const head = chunk(parts[0], firstSize);
    if (head.length < 2) return parts;
    return [head[0], head.slice(1).join(" "), ...parts.slice(1)];
}
/** How quiet the reply gets while the user talks over it: audible, but not covering. */
const DUCKED_VOLUME = 0.3;

/**
 * Speaks text chunks one after another. Local speech uses the host's OS synthesizer; cloud speech
 * fetches bytes and hands them straight to the host player (`PlayBytesAsync`), never writing an
 * intermediate file in the plugin. One block is claimed across windows via the app half so two
 * windows never read the same reply.
 *
 * Pending: the host Audio service has no output-device listing or sink selection yet. When
 * `Audio.ListOutputDevicesAsync` / a `deviceId` play option lands upstream, add the output
 * device setting and pass the selected sink here.
 */
function createSpeech(rt, credentials) {
    let generation = 0;
    let queue = Promise.resolve();
    let speaking = false;
    let lastError = "";
    let hushed = "";
    let currentID = "";
    let volume = 1;
    /** Active cloud clip, so the pause fallback does not touch a stale clip. */
    let activeClip = null;
    let lastText = "";
    let caption = "";
    /** Runtime check until the host type declarations include `Audio.SetVolume`. */
    let liveVolume = typeof rt.Audio.SetVolume === "function";

    function clampVolume(value) {
        return Math.max(0, Math.min(1, value));
    }

    /**
     * Applies the gain to the active clip when the host exposes live volume. Returns false
     * when ducking must fall back to pausing the clip (older hosts or a failing call).
     */
    function setLiveVolume(value) {
        volume = clampVolume(value);
        if (!liveVolume) return false;
        try {
            rt.Audio.SetVolume(volume);
            return true;
        } catch {
            liveVolume = false;
            return false;
        }
    }

    function pauseClip(clip) {
        if (!clip || clip.paused) return;
        clip.paused = true;
        try {
            rt.Audio.Pause();
        } catch {}
    }

    function resumeClip(clip) {
        if (!clip || !clip.paused) return;
        clip.paused = false;
        try {
            rt.Audio.Resume();
        } catch {}
    }

    function setSpeaking(value) {
        if (speaking === value) return;
        speaking = value;
        rt.refresh();
    }

    /**
     * Runs a user-configured local TTS command (for example a VieNeu-TTS wrapper) instead of
     * the OS voice. Contract: the command receives the chunk text as UTF-8 on stdin and must
     * write base64-encoded WAV audio to stdout. The next chunk is synthesized while the
     * current one plays, mirroring the cloud prefetch.
     */
    async function speakLocalCommand(command, parts, ticket) {
        const synthesize = (part) => {
            const pending = (async () => {
                const output = await rt.Process.RunAsync({
                    program: command,
                    args: [],
                    stdin: part,
                    timeout: LOCAL_COMMAND_TIMEOUT_SECONDS,
                    encoding: "utf8",
                });
                if (!output.ok) {
                    const detail = output.timedOut
                        ? rt.I18n.T("error.timedOut")
                        : (output.stderr || output.error || "").trim();
                    throw new Error(
                        `${rt.I18n.T("error.localCommandFailed")}: ${detail || rt.I18n.T("error.exitCode", { code: output.code ?? "unknown" })}`
                    );
                }
                const bytes = decodeBase64(String(output.stdout || ""));
                if (bytes.length === 0) throw new Error(rt.I18n.T("error.cloudNoAudio"));
                return bytes;
            })();
            pending.catch(() => {});
            return pending;
        };
        let nextChunk = synthesize(parts[0]);
        for (let index = 0; index < parts.length; index++) {
            if (ticket !== generation) return;
            const bytes = await nextChunk;
            if (ticket !== generation) return;
            if (index + 1 < parts.length) nextChunk = synthesize(parts[index + 1]);
            const clip = { paused: false };
            activeClip = clip;
            let completed = false;
            try {
                const playback = rt.Audio.PlayBytesAsync(bytes, "audio/wav", {
                    volume: liveVolume ? volume : 1,
                });
                if (!liveVolume && volume < 1) pauseClip(clip);
                completed = await playback;
            } finally {
                if (activeClip === clip) activeClip = null;
            }
            if (ticket !== generation || !completed) return;
        }
    }

    async function perform(text, id, ticket, remember = true) {
        const clean = plainText(text);
        if (!clean) return;

        currentID = id;
        if (remember) {
            lastText = clean;
            caption = clean;
        }
        rt.refresh();
        setSpeaking(true);
        try {
            const settings = rt.settings.get();
            const fastMode = settings.speak.fastMode === true;
            const parts = speechParts(clean, fastMode);
            if (settings.outputEngine === "local") {
                if (!settings.speak.localEnabled) {
                    throw new Error(rt.I18n.T("error.localSpeechDisabled"));
                }
                const command = String(settings.speak.localCommand || "").trim();
                if (command) {
                    await speakLocalCommand(command, parts, ticket);
                    return;
                }
                const rate = normalizeLocalRate(
                    settings.speak.localRate * (fastMode ? FAST_RATE_MULTIPLIER : 1)
                );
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
            const speed = fastMode
                ? normalizeCloudSpeed((settings.speak.cloudSpeed || 1) * FAST_RATE_MULTIPLIER)
                : normalizeCloudSpeed(settings.speak.cloudSpeed);
            const requestChunk = (part) => {
                const pending = speakCloud(
                    rt,
                    {
                        text: part,
                        url,
                        model: settings.speak.cloudModel,
                        voice: settings.speak.cloudVoice,
                        format: settings.speak.format,
                        speed,
                    },
                    resolved.key
                );
                // Cancellation may skip awaiting this promise; keep its rejection handled.
                pending.catch(() => {});
                return pending;
            };
            // Start chunk 0 immediately, then prefetch one chunk ahead while the current one plays.
            let nextChunk = requestChunk(parts[0]);
            for (let index = 0; index < parts.length; index++) {
                if (ticket !== generation) return;
                const spoken = await nextChunk;
                if (ticket !== generation) return;
                if (index + 1 < parts.length) {
                    nextChunk = requestChunk(parts[index + 1]);
                }
                const clip = { paused: false };
                activeClip = clip;
                let completed = false;
                try {
                    const playback = rt.Audio.PlayBytesAsync(spoken.bytes, spoken.mime, {
                        volume: liveVolume ? volume : 1,
                    });
                    if (!liveVolume && volume < 1) pauseClip(clip);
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

    /**
     * Speaks a short wake acknowledgement through the configured TTS path. It is
     * not remembered as the last reply, so "repeat" never re-reads it.
     */
    function acknowledge(text) {
        if (!text || speaking) return Promise.resolve(false);
        const id = `wake-ack:${rt.System.Now()}:${rt.System.RandomId()}`;
        if (!rt.claim(id)) return Promise.resolve(false);
        const ticket = generation;
        const job = queue.then(async () => {
            if (ticket !== generation) return false;
            await perform(text, id, ticket, false);
            return true;
        });
        queue = job.catch(() => false);
        return job;
    }

    /** Lowers the reply while the user talks, so it does not cover their voice. */
    function duck() {
        if (setLiveVolume(DUCKED_VOLUME)) return;
        // Fallback for hosts whose clip backend has no live gain control: pause the active clip
        // so the reply still gets out of the user's way on the first sound.
        pauseClip(activeClip);
    }

    /** Puts the reply back to its volume, when the sound was a cough. */
    function restore() {
        if (setLiveVolume(1)) return;
        resumeClip(activeClip);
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

    /** Re-reads the last reply (voice command "repeat"). */
    function repeatLast() {
        if (!lastText) return false;
        hushed = "";
        void speak(lastText, `repeat:${rt.System.Now()}:${rt.System.RandomId()}`);
        return true;
    }

    /** Multiplies the configured rate (voice commands "slower"/"faster"); returns the new rate. */
    function adjustRate(factor) {
        let rate = 1;
        rt.settings.update((draft) => {
            draft.speak.localRate = normalizeLocalRate(draft.speak.localRate * factor);
            if (draft.speak.cloudSpeed !== null) {
                draft.speak.cloudSpeed = normalizeCloudSpeed(draft.speak.cloudSpeed * factor);
            }
            rate = draft.speak.localRate;
        });
        rt.refresh();
        return rate;
    }

    return {
        speak,
        acknowledge,
        speaking: () => speaking,
        caption: () => caption,
        repeatLast,
        adjustRate,
        duck,
        restore,
        cancel,
    };
}

module.exports = { createSpeech, speechParts, FAST_RATE_MULTIPLIER };
