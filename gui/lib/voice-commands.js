const { normalizeWords } = require("./wake-word");

/** Exact phrases (after normalization) that control playback instead of reaching the agent. */
const COMMANDS = {
    stop: ["stop", "dung lai", "dung", "im lang", "para", "detente", "silencio"],
    repeat: ["repeat", "read again", "say again", "doc lai", "noi lai", "repite", "lee otra vez"],
    slower: ["slower", "speak slower", "noi cham thoi", "noi cham lai", "cham thoi", "mas despacio", "habla mas despacio"],
    faster: ["faster", "speak faster", "noi nhanh hon", "nhanh hon", "mas rapido", "habla mas rapido"],
};

/** Returns "stop" | "repeat" | "slower" | "faster" for a whole-utterance command, else null. */
function matchVoiceCommand(text) {
    const said = normalizeWords(text).join(" ");
    if (!said) return null;
    for (const [command, phrases] of Object.entries(COMMANDS)) {
        if (phrases.includes(said)) return command;
    }
    return null;
}

module.exports = { matchVoiceCommand, COMMANDS };
