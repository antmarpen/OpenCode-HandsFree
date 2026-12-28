/** Pure wake-phrase matching for conversation transcripts. */

function normalizeWords(text) {
    return String(text || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(" ")
        .filter(Boolean);
}

/**
 * Finds the wake phrase in a transcript. Matching ignores case, punctuation and
 * diacritics, so "Hey, OpenCode!" and "hey opencode" are the same phrase.
 * Returns the words after the phrase as the command text ("" when the user
 * only said the phrase), or null when the phrase is absent.
 */
function matchWakePhrase(text, phrase) {
    const words = normalizeWords(text);
    const wanted = normalizeWords(phrase);
    if (!wanted.length || words.length < wanted.length) return null;
    for (let at = 0; at + wanted.length <= words.length; at++) {
        if (wanted.every((word, i) => words[at + i] === word)) {
            return { command: words.slice(at + wanted.length).join(" ") };
        }
    }
    return null;
}

/** Spoken acknowledgement phrases (en/vi/es), normalized for echo detection. */
const WAKE_ACK_PHRASES = ["mm hmm listening", "um dang nghe", "aja te escucho"];

/**
 * True when a transcript is (mostly) the wake acknowledgement played through the
 * speakers, so the conversation drops it instead of sending it to the agent.
 */
function isWakeAckEcho(text) {
    const words = normalizeWords(text).join(" ");
    if (!words) return false;
    return WAKE_ACK_PHRASES.some((phrase) => words === phrase || words.startsWith(phrase + " "));
}

module.exports = { normalizeWords, matchWakePhrase, isWakeAckEcho, WAKE_ACK_PHRASES };
