const { chunk, plainText } = require("../lib/text");
const { errorForLog } = require("../lib/errors");
const { safeURL } = require("../lib/urls");
const { normalizeCloudSpeed, normalizeLocalRate } = require("../lib/speech-options");
const { speakCloud } = require("./speech-cloud");

/** Characters per spoken chunk: short enough to stop quickly, long enough to sound natural. */
const CHUNK_SIZE = 600;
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

    function setLiveVolume(value) {
        volume = Math.max(0, Math.min(1, value));
        rt.Audio.SetVolume(volume);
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
                const rate = normalizeLocalRate(settings.speak.localRate);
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
            const speed = normalizeCloudSpeed(settings.speak.cloudSpeed);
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
                const completed = await rt.Audio.PlayBytesAsync(spoken.bytes, spoken.mime, {
                    volume,
                });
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
        setLiveVolume(DUCKED_VOLUME);
    }

    /** Puts the reply back to its volume, when the sound was a cough. */
    function restore() {
        setLiveVolume(1);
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
