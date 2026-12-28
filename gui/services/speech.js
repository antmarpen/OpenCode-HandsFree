const { chunk, plainText } = require("../lib/text");
const { errorForLog } = require("../lib/errors");
const { outputParserFor } = require("../lib/parsers");
const { createOutputSystemParser } = require("./parsers/output-system");
const { createOutputProgramParser } = require("./parsers/output-program");
const { createOutputLocalServerParser } = require("./parsers/output-local-server");
const { createOutputCloudParser } = require("./parsers/output-cloud");

/** Characters per spoken chunk: short enough to stop quickly, long enough to sound natural. */
const CHUNK_SIZE = 600;
/** How quiet the reply gets while the user talks over it: audible, but not covering. */
const DUCKED_VOLUME = 0.3;

/**
 * Speaks text chunks one after another through the selected output parser. Shared playback,
 * prefetch, ducking, cancellation and cross-window reply claiming live here. Each parser owns
 * its synthesis protocol and declares optional capabilities in the parser catalog.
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
    let activeClip = null;
    let activeParser = null;
    /** Runtime check until the host type declarations include `Audio.SetVolume`. */
    let liveVolume = typeof rt.Audio.SetVolume === "function";

    const parsers = {
        system: createOutputSystemParser(rt),
        program: createOutputProgramParser(rt),
        "local-server": createOutputLocalServerParser(rt),
        cloud: createOutputCloudParser(rt, credentials),
    };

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

    async function playChunks(parts, requestChunk, ticket) {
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
    }

    async function perform(text, id, ticket) {
        const clean = plainText(text);
        if (!clean) return;

        currentID = id;
        setSpeaking(true);
        try {
            const settings = rt.settings.get();
            const parts = chunk(clean, CHUNK_SIZE);
            const meta = outputParserFor(settings);
            const parser = parsers[meta.id] || parsers.system;
            activeParser = parser;
            const ctx = {
                settings,
                isCurrent: () => ticket === generation,
                playChunks: (list, requestChunk) => playChunks(list, requestChunk, ticket),
            };
            await parser.speak(parts, ctx);
        } catch (error) {
            if (ticket !== generation) return;
            const failure = errorForLog(error);
            if (failure === lastError) return;
            lastError = failure;
            rt.Toast.Error(rt.I18n.T("status.speakFailed"), failure);
        } finally {
            if (ticket === generation) {
                activeParser = null;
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
        if (activeParser && typeof activeParser.duck === "function") {
            activeParser.duck();
            return;
        }
        if (setLiveVolume(DUCKED_VOLUME)) return;
        // Fallback for hosts whose clip backend has no live gain control: pause the active clip
        // so the reply still gets out of the user's way on the first sound.
        pauseClip(activeClip);
    }

    /** Puts the reply back to its volume, when the sound was a cough. */
    function restore() {
        if (activeParser && typeof activeParser.restore === "function") {
            activeParser.restore();
            return;
        }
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
        activeParser = null;
        volume = 1;
        activeClip = null;
        for (const parser of Object.values(parsers)) {
            try {
                if (parser && typeof parser.cancel === "function") parser.cancel();
            } catch {}
        }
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
