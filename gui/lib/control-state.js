/**
 * Maps the voice services to the floating control's visual state. Kept pure so
 * priority rules can be tested without Electron or host services.
 */
function resolveControlState(input) {
    const {
        flags = {},
        inputReady = false,
        outputReady = false,
        recording = false,
        working = false,
        speaking = false,
        conversationRunning = false,
        conversationTalking = false,
        conversationSpeakingNow = false,
    } = input;

    if (speaking) {
        return { visible: true, state: "playing", conversation: Boolean(flags.conversation) };
    }

    if (flags.conversation) {
        if (!inputReady || !outputReady) {
            return { visible: false, state: "hidden", conversation: true };
        }
        if (conversationRunning) {
            if (conversationTalking && conversationSpeakingNow) {
                return { visible: true, state: "voice", conversation: true };
            }
            if (working) {
                return { visible: true, state: "processing", conversation: true };
            }
            return { visible: true, state: "listening", conversation: true };
        }
        return { visible: true, state: "armed", conversation: true };
    }

    if (!flags.input || !inputReady) {
        return { visible: false, state: "hidden", conversation: false };
    }
    if (recording) return { visible: true, state: "recording", conversation: false };
    if (working) return { visible: true, state: "processing", conversation: false };
    return { visible: true, state: "idle", conversation: false };
}

module.exports = { resolveControlState };
