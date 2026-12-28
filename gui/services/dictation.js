const { inspect, scanPeak } = require("../lib/wav");
const { trimTurn } = require("../lib/turn-audio");
const { readFlags } = require("../lib/flags");
const { resolveTarget } = require("../lib/target");
const { createTurnQueue } = require("../lib/turn-queue");
const { yieldToHost } = require("../lib/cooperate");
const { matchWakePhrase, isWakeAckEcho } = require("../lib/wake-word");
const { matchVoiceCommand } = require("../lib/voice-commands");

/** How long conversation stays awake after the wake phrase or a delivered turn. */
const WAKE_AWAKE_MS = 60000;

const MIN_SECONDS = 0.4;
const MIN_PEAK = 0.001;
const MANUAL_MAX_SECONDS = 120;
const CONVERSATION_MAX_SECONDS = 300;
/** Bytes scanned per slice: about 4 s of 16 kHz mono 16-bit audio, well inside the host budget. */
const AUDIO_SCAN_CHUNK_BYTES = 128000;

/**
 * Inspects a WAV without a long synchronous peak scan. Each slice yields to the
 * host, because the Psychoscript VM aborts a run that stays busy past 250 ms.
 * Returns null when the capture was cancelled while the scan was yielding.
 */
async function inspectAudio(audio, cancelled) {
    const info = inspect(audio, false);
    if (!info.valid || (info.bitsPerSample !== 16 && info.bitsPerSample !== 8)) {
        return { ...info, peak: 0 };
    }
    let peak = 0;
    for (let offset = 0; offset < info.dataLength; offset += AUDIO_SCAN_CHUNK_BYTES) {
        if (cancelled()) return null;
        const end = Math.min(info.dataLength, offset + AUDIO_SCAN_CHUNK_BYTES);
        peak = Math.max(peak, scanPeak(audio, info, offset, end));
        if (end < info.dataLength) await yieldToHost();
    }
    if (cancelled()) return null;
    return { ...info, peak };
}

/**
 * Owns the microphone capture for one window: manual dictation and the conversation loop's
 * listening capture. A capture is stopped as a whole and trimmed in JS; the host API has no
 * incremental buffer.
 */
function createDictation(rt, deps) {
    let handle = null;
    let levelConnection = null;
    let target = null;
    let mode = null;
    let recordingToast = null;
    let recording = false;
    let working = false;
    let level = 0;
    let starting = false;
    let startSeq = 0;
    let generation = 0;
    let capturedAt = 0;
    const turns = createTurnQueue(8);
    let drainingGeneration;
    let awakeUntil = 0;
    let lastHeard = "";

    const stateChanged = () => rt.refresh();

    function disconnectLevel() {
        if (levelConnection) {
            try {
                levelConnection.Disconnect();
            } catch {}
            levelConnection = null;
        }
    }

    function dismissToast() {
        if (recordingToast) {
            try {
                recordingToast.Dismiss();
            } catch {}
            recordingToast = null;
        }
    }

    function clearCapture() {
        disconnectLevel();
        handle = null;
        target = null;
        mode = null;
        recording = false;
        level = 0;
        capturedAt = 0;
        dismissToast();
    }

    function cancel() {
        generation++;
        turns.clear();
        working = false;
        discardCapture();
    }

    function discardCapture() {
        startSeq++;
        starting = false;
        if (handle) {
            try {
                handle.Cancel();
            } catch {}
        }
        clearCapture();
        stateChanged();
    }

    async function start(nextMode, barge) {
        if (handle || starting || (working && nextMode !== "conversation")) return false;
        const resolved = resolveTarget(rt);
        if (!resolved) return false;
        if (!readFlags(rt, resolved).input) {
            rt.Toast.Info(rt.I18n.T("status.inputOff"));
            return false;
        }

        const settings = rt.settings.get();
        const localIncomplete =
            !(settings.transcribe.localServerURL || "").trim() &&
            (!settings.transcribe.localBinary.trim() || !settings.transcribe.localModel.trim());
        if (settings.inputEngine === "local" && localIncomplete) {
            rt.Toast.Error(
                rt.I18n.T("status.missingLocal"),
                rt.I18n.T("status.missingLocal.description")
            );
            rt.Layout.OpenSettings("voice");
            return false;
        }

        starting = true;
        const seq = ++startSeq;
        try {
            if (barge) deps.interrupt();

            let capture = null;
            try {
                capture = await rt.Audio.StartCaptureAsync({
                    deviceId: settings.transcribe.inputDevice.trim() || undefined,
                    sampleRate: 16000,
                    channels: 1,
                    format: "wav",
                    maxSeconds:
                        nextMode === "conversation"
                            ? CONVERSATION_MAX_SECONDS
                            : MANUAL_MAX_SECONDS,
                });
            } catch (error) {
                if (seq === startSeq) {
                    rt.Toast.Error(rt.I18n.T("status.micDenied"), String(error));
                }
                return false;
            }
            if (seq !== startSeq) {
                if (capture) {
                    try {
                        capture.Cancel();
                    } catch {}
                }
                return false;
            }
            if (!capture) {
                rt.Toast.Error(rt.I18n.T("status.micDenied"));
                return false;
            }

            handle = capture;
            mode = nextMode;
            target = { ...resolved };
            recording = true;
            level = 0;
            capturedAt = rt.System.Now();
            levelConnection = capture.Level.Connect((value) => {
                if (handle !== capture) return;
                level = typeof value === "number" && Number.isFinite(value) ? value : 0;
            });
            if (nextMode === "manual") {
                recordingToast = rt.Toast.Show({
                    title: rt.I18n.T("status.recording"),
                    description: rt.I18n.T("status.recordingDetail"),
                    persistent: true,
                });
            }
            stateChanged();
            return true;
        } finally {
            if (seq === startSeq) starting = false;
        }
    }

    function takeCapture() {
        const current = handle;
        if (!current) return null;
        const taken = {
            current,
            mode,
            target: target ? { ...target } : null,
            capturedAt,
        };
        clearCapture();
        return taken;
    }

    async function finishCurrent(trim, released) {
        const taken = takeCapture();
        if (!taken) return;
        const gen = generation;
        if (taken.mode === "conversation") {
            let raw;
            try {
                raw = await taken.current.StopAsync();
            } catch (error) {
                if (gen === generation) rt.Console.Warn("voice: capture stop failed", String(error));
                return;
            } finally {
                // Open the next input before scanning or uploading this WAV.
                if (released) released();
            }
            if (gen !== generation || !raw || raw.byteLength === 0) return;
            const audio = trimTurn(raw, taken.capturedAt, trim);
            if (!turns.push({ audio, taken })) {
                if (gen === generation) rt.Console.Warn("voice: turn queue full; capture discarded");
                return;
            }
            void drainTurns();
            return;
        }
        await processCapture(taken, gen);
    }

    async function drainTurns() {
        const gen = generation;
        if (drainingGeneration === gen) return;
        drainingGeneration = gen;
        try {
            let item;
            while (gen === generation && (item = turns.shift())) {
                await processCapture(item.taken, gen, item.audio);
            }
        } finally {
            if (drainingGeneration === gen) drainingGeneration = undefined;
        }
    }

    async function processCapture(taken, gen, stoppedAudio) {
        const currentMode = taken.mode;
        const session = taken.target;
        const quiet =
            currentMode === "conversation" ||
            Boolean(session && readFlags(rt, session).conversation);

        working = true;
        stateChanged();

        try {
            let audio;
            try {
                audio = stoppedAudio || await taken.current.StopAsync();
            } catch (error) {
                if (gen === generation) {
                    if (quiet) rt.Console.Warn("voice: capture stop failed", String(error));
                    else rt.Toast.Error(rt.I18n.T("status.transcribeFailed"), String(error));
                }
                return;
            }
            if (gen !== generation) return;
            if (!audio || audio.byteLength === 0) {
                if (!quiet) rt.Toast.Info(rt.I18n.T("status.noSpeech"));
                return;
            }

            const stats = await inspectAudio(audio, () => gen !== generation);
            if (!stats || gen !== generation) return;
            if (stats.duration < MIN_SECONDS) {
                if (!quiet) rt.Toast.Info(rt.I18n.T("status.noSpeech"));
                return;
            }
            if (stats.peak < MIN_PEAK) {
                if (!quiet) {
                    rt.Toast.Show({
                        title: rt.I18n.T("status.noMicrophoneAudio"),
                        description: rt.I18n.T("status.noMicrophoneAudio.description"),
                    });
                }
                return;
            }

            const settings = rt.settings.get();
            const result = await deps.transcribe(audio, settings);
            if (gen !== generation) return;
            let text = String((result && result.text) || "").trim();
            // Never send our own wake acknowledgement, picked up by the microphone.
            if (currentMode === "conversation" && isWakeAckEcho(text)) return;
            if (currentMode === "conversation" && (settings.conversation || {}).wakeWord) {
                const now = rt.System.Now();
                if (now > awakeUntil) {
                    const match = matchWakePhrase(text, settings.conversation.wakePhrase);
                    if (!match) return; // Not addressed to the agent; drop the turn.
                    awakeUntil = now + WAKE_AWAKE_MS;
                    text = match.command;
                    if (!text) {
                        rt.Toast.Info(rt.I18n.T("status.wakeHeard"));
                        // Short spoken acknowledgement so the user knows it woke up.
                        // The echo of this phrase is dropped by isWakeAckEcho below,
                        // and the echo guard raises the barge-in threshold while it plays.
                        if (
                            settings.conversation.wakeAck !== false &&
                            deps.speech &&
                            deps.speech.acknowledge
                        ) {
                            await deps.speech.acknowledge(rt.I18n.T("status.wakeAck"));
                        }
                        return;
                    }
                } else {
                    awakeUntil = now + WAKE_AWAKE_MS;
                }
            }
            if (!text) {
                if (!quiet) rt.Toast.Info(rt.I18n.T("status.noSpeech"));
                return;
            }
            lastHeard = text;
            rt.refresh();
            if (
                currentMode === "conversation" &&
                (settings.conversation || {}).voiceCommands !== false &&
                deps.speech
            ) {
                const command = matchVoiceCommand(text);
                if (command === "stop") {
                    if (deps.stopSpeaking) deps.stopSpeaking();
                    return;
                }
                if (command === "repeat") {
                    if (!deps.speech.repeatLast()) {
                        rt.Toast.Info(rt.I18n.T("status.nothingToRepeat"));
                    }
                    return;
                }
                if (command === "slower" || command === "faster") {
                    const rate = deps.speech.adjustRate(command === "slower" ? 0.85 : 1.18);
                    rt.Toast.Info(rt.I18n.T("status.rateChanged", { rate: rate.toFixed(2) }));
                    return;
                }
            }
            if (session) {
                const send =
                    currentMode === "conversation" || readFlags(rt, session).conversation;
                try {
                    await deps.deliver(session, text, { send });
                } catch (error) {
                    if (gen === generation) rt.Toast.Error(rt.I18n.T("status.sendFailed"), String(error));
                }
            }
        } catch (error) {
            if (gen !== generation) return;
            if (quiet) rt.Console.Warn("voice: turn failed", String(error));
            else rt.Toast.Error(rt.I18n.T("status.transcribeFailed"), String(error));
        } finally {
            if (gen === generation) {
                working = false;
                stateChanged();
            }
        }
    }

    // Switching dictation off in the chat also stops what it already started.
    rt.voice.Changed.Connect((sessionId) => {
        if (!target || target.draft || target.id !== sessionId) return;
        if (readFlags(rt, sessionId).input) return;
        if (recording || working) cancel();
    });
    rt.Disposing.Connect(() => cancel());

    return {
        recording: () => recording,
        queueFull: () => turns.full(),
        working: () => working,
        active: () => recording || working,
        level: () => level,
        alive: () => Boolean(handle && handle.Recording()),
        captureStartedAt: () => capturedAt,
        lastHeard: () => lastHeard,
        toggle: async () => {
            if (handle) await finishCurrent(null);
            else await start("manual", true);
        },
        listen: () => {
            if (handle || starting) return Promise.resolve(false);
            return start("conversation", false);
        },
        stopTurn: (trim, released) => {
            if (!handle) {
                if (released) released();
                return Promise.resolve();
            }
            return finishCurrent(trim || null, released);
        },
        discardCapture,
        cancel,
    };
}

module.exports = { createDictation };
