const { readFlags, sessionKey } = require("../lib/flags");
const { rmsToLevel } = require("../lib/meter");

/** How often the driver reads the microphone level. */
const TICK_MS = 40;
/** Logarithmic meter threshold that separates voice from background silence. */
const VOICE_LEVEL = 0.22;
/** Voiced time needed to interrupt a spoken reply. */
const BARGE_MS = 600;
/** Voiced silence that resets the barge-in accumulator. */
const BARGE_QUIET_MS = 1500;
/** Silence after which the reply gets its volume back. */
const BARGE_RESTORE_MS = 700;
/** Voiced time that makes a sound the user's own: less than this is a cough or echo. */
const TURN_VOICE_MS = 600;

/**
 * Runs a hands-free conversation in the routed chat. The host capture API returns the whole
 * buffer on stop, so each listening turn is its own capture: the driver watches the level
 * signal and restarts listening when the host releases the microphone. Transcription
 * runs independently. The reply is quietened while the user talks over it; prolonged voice
 * stops playback instead.
 */
function createConversation(rt, deps) {
    const { dictation, speech, status, stopSpeaking } = deps;

    let phaseValue = "idle";
    let runningValue = false;
    const engaged = new Set();
    let runOwner;
    let owner;
    let heard = false;
    let lastVoice = 0;
    let voiceStartAt = 0;
    let voiceLastAt = 0;
    let suspended = false;
    let wasPlaying = false;
    let voiceMs = 0;
    let smoothedLevel = 0;
    let turnVoiceMs = 0;
    let ducked = false;
    let nextListenAt = 0;
    let opening = false;
    let closing = false;

    function setPhase(value) {
        if (phaseValue === value) return;
        phaseValue = value;
        rt.refresh();
    }

    function setRunning(value) {
        if (runningValue === value) return;
        runningValue = value;
        rt.refresh();
    }

    const routed = () => rt.Sessions.Routed();
    const modeOn = () => {
        const session = routed();
        return Boolean(session && readFlags(rt, session).conversation);
    };
    const ready = () => status.inputReady() && status.outputReady();
    const armed = () => modeOn() && ready() && !runningValue;
    const talking = () => heard && turnVoiceMs >= TURN_VOICE_MS;
    const speakingNow = () =>
        runningValue && heard && lastVoice > 0 && rt.System.Now() - lastVoice < 350;

    function listen() {
        const session = routed();
        if (!session || !runningValue || suspended || sessionKey(session) !== runOwner) return;
        if (opening || closing || dictation.recording()) return;
        if (rt.System.Now() < nextListenAt) return;

        opening = true;
        void dictation.listen().then((started) => {
            opening = false;
            if (started) {
                owner = sessionKey(session);
                smoothedLevel = 0;
                nextListenAt = 0;
            } else if (runningValue && !suspended && sessionKey(session) === runOwner) {
                nextListenAt = rt.System.Now() + 3000;
            }
        });
    }

    function clearTurn() {
        if (ducked) {
            ducked = false;
            speech.restore();
        }
        owner = undefined;
        heard = false;
        smoothedLevel = 0;
        voiceMs = 0;
        turnVoiceMs = 0;
        voiceStartAt = 0;
        voiceLastAt = 0;
        wasPlaying = false;
    }

    function finishTurn() {
        // Keep recording through a slow provider instead of discarding a full turn.
        if (dictation.queueFull()) return;
        const voiceStart = voiceStartAt;
        const voiceLast = voiceLastAt;
        clearTurn();

        if (rt.Composer.Text().trim()) {
            rt.Toast.Info(rt.I18n.T("status.conversationBlocked"));
            dictation.discardCapture();
            return;
        }

        setPhase("transcribing");
        closing = true;
        const trim = voiceStart ? { startAt: voiceStart, endAt: voiceLast } : null;
        void dictation.stopTurn(trim, () => {
            closing = false;
            listen();
        });
    }

    function pause() {
        if (runningValue) {
            dictation.cancel();
            setRunning(false);
        }
        clearTurn();
        setPhase("idle");
    }

    function halt() {
        if (runningValue) {
            dictation.cancel();
            stopSpeaking();
            setRunning(false);
        }
        clearTurn();
        setPhase("idle");
    }

    function start() {
        const session = routed();
        if (!session || !modeOn() || !ready() || runningValue) return;
        stopSpeaking();
        engaged.add(sessionKey(session));
        runOwner = sessionKey(session);
        clearTurn();
        nextListenAt = 0;
        setRunning(true);
        setPhase("listening");
        listen();
    }

    function stop() {
        const current = routed();
        const key = current ? sessionKey(current) : runOwner;
        if (key) engaged.delete(key);
        if (runOwner === key) runOwner = undefined;
        halt();
    }

    function tick() {
        const session = routed();
        if (!session) {
            pause();
            return;
        }
        const key = sessionKey(session);

        if (!readFlags(rt, session).conversation) {
            engaged.delete(key);
            if (runOwner === key) {
                runOwner = undefined;
                halt();
            } else {
                pause();
            }
            return;
        }

        if (!engaged.has(key)) {
            if (runOwner === key) {
                runOwner = undefined;
                halt();
            } else if (runningValue) {
                pause();
            } else {
                clearTurn();
                setPhase("idle");
            }
            return;
        }

        if (runOwner !== key) {
            pause();
            runOwner = key;
            nextListenAt = 0;
            setRunning(true);
            setPhase("listening");
        } else if (!runningValue) {
            nextListenAt = 0;
            setRunning(true);
            setPhase("listening");
        }

        if (!ready()) {
            engaged.delete(key);
            if (runOwner === key) {
                runOwner = undefined;
                halt();
            } else {
                pause();
            }
            return;
        }

        if (suspended) {
            setPhase("suspended");
            return;
        }

        if (!dictation.recording()) {
            listen();
            setPhase(closing ? "transcribing" : "listening");
            return;
        }

        if (owner === undefined) {
            setPhase("idle");
            return;
        }

        if (!dictation.alive()) {
            // A capped host capture still has audio; stop and enqueue it rather than discard it.
            if (heard) finishTurn();
            else {
                dictation.discardCapture();
                setPhase("listening");
            }
            return;
        }

        const now = rt.System.Now();
        const playing = speech.speaking();

        if (wasPlaying && !playing) {
            if (ducked) {
                ducked = false;
                speech.restore();
            }
            if (!heard || turnVoiceMs < TURN_VOICE_MS) {
                dictation.discardCapture();
                clearTurn();
                listen();
                return;
            }
            voiceMs = 0;
        }
        if (playing && !wasPlaying) voiceMs = 0;
        wasPlaying = playing;

        const level = rmsToLevel(dictation.level());
        smoothedLevel += (level - smoothedLevel) * (level > smoothedLevel ? 0.6 : 0.2);
        const voiced = smoothedLevel >= VOICE_LEVEL;

        if (voiced) {
            if (!heard) {
                heard = true;
                turnVoiceMs = 0;
                voiceStartAt = now;
            }
            turnVoiceMs += TICK_MS;
            voiceLastAt = now;
            lastVoice = now;
        }

        if (playing && voiced) {
            voiceMs += TICK_MS;
            // The reply quiets down at the first sound, so it never covers the first word; a
            // burst like a cough brings the volume back as soon as the sound stops.
            if (!ducked) {
                ducked = true;
                speech.duck();
            }
        } else if (ducked && now - lastVoice > BARGE_RESTORE_MS) {
            ducked = false;
            speech.restore();
        }

        if (!playing || now - lastVoice > BARGE_QUIET_MS) {
            voiceMs = 0;
        }

        if (playing && voiceMs >= BARGE_MS) {
            stopSpeaking();
            ducked = false;
            voiceMs = 0;
            wasPlaying = false;
        }

        if (!playing && heard && now - lastVoice >= rt.settings.get().conversation.silenceMs) {
            finishTurn();
            return;
        }

        setPhase(playing ? "speaking" : "listening");
    }

    function onBlur() {
        if (!runningValue || !modeOn()) return;
        if (!rt.settings.get().conversation.suspendOnBlur) return;
        suspended = true;
        clearTurn();
        dictation.cancel();
        setPhase("suspended");
    }

    function onFocus() {
        suspended = false;
    }

    const timer = setInterval(tick, TICK_MS);
    rt.FocusChanged.Connect((focused) => {
        if (focused) onFocus();
        else onBlur();
    });
    rt.Disposing.Connect(() => {
        clearInterval(timer);
        runningValue = false;
        dictation.cancel();
        speech.cancel();
    });

    return {
        armed,
        running: () => runningValue,
        talking,
        speakingNow,
        phase: () => phaseValue,
        start,
        stop,
    };
}

module.exports = { createConversation };
