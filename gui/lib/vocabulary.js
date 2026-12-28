/**
 * Personal vocabulary for transcription.
 *
 * The user edits one text setting, one entry per line (commas also split):
 *   OpenCode
 *   VieNeu-TTS
 *   open code => OpenCode
 * Plain entries and replacement targets are passed to Whisper as its initial
 * prompt (hotwords), which biases recognition toward those spellings.
 * Replacement pairs additionally fix the finished transcript when the model
 * still hears the left side. Matching is case-insensitive and whole-phrase.
 */

/** Whisper only conditions on roughly the last 224 prompt tokens. */
const MAX_PROMPT_CHARS = 800;

function parseVocabulary(text) {
    const words = [];
    const replacements = [];
    const seen = new Set();
    for (const raw of String(text || "").split(/[\n,;]+/)) {
        const entry = raw.trim();
        if (!entry) continue;
        const arrow = entry.indexOf("=>");
        if (arrow >= 0) {
            const from = entry.slice(0, arrow).trim();
            const to = entry.slice(arrow + 2).trim();
            if (from && to && from !== to) {
                replacements.push([from, to]);
                if (!seen.has(to.toLowerCase())) {
                    seen.add(to.toLowerCase());
                    words.push(to);
                }
            }
        } else if (!seen.has(entry.toLowerCase())) {
            seen.add(entry.toLowerCase());
            words.push(entry);
        }
    }
    return { words, replacements };
}

/** Initial-prompt text for Whisper, or "" when no vocabulary is set. */
function vocabularyPrompt(text) {
    const { words } = parseVocabulary(text);
    let prompt = "";
    for (const word of words) {
        if (word.length > MAX_PROMPT_CHARS) continue;
        const next = prompt ? `${prompt}, ${word}` : word;
        if (next.length > MAX_PROMPT_CHARS) break;
        prompt = next;
    }
    return prompt;
}

function isWordChar(ch) {
    // Letters (including accented) and digits join words; punctuation such
    // as an em dash does not, even though it is outside ASCII.
    return /[a-z0-9]/i.test(ch) || ch.toLowerCase() !== ch.toUpperCase();
}

/** Applies replacement pairs to a transcript, whole-phrase, case-insensitive. */
function applyReplacements(text, vocabularyText) {
    let out = String(text || "");
    const { replacements } = parseVocabulary(vocabularyText);
    // Longest first so a phrase wins over a word inside it.
    replacements.sort((a, b) => b[0].length - a[0].length);
    for (const [from, to] of replacements) {
        const haystack = out.toLowerCase();
        const needle = from.toLowerCase();
        let result = "";
        let at = 0;
        for (;;) {
            const found = haystack.indexOf(needle, at);
            if (found < 0) {
                result += out.slice(at);
                break;
            }
            const before = found > 0 ? out[found - 1] : "";
            const after = found + needle.length < out.length ? out[found + needle.length] : "";
            const bounded =
                (!before || !isWordChar(before)) && (!after || !isWordChar(after));
            result += out.slice(at, found) + (bounded ? to : out.slice(found, found + needle.length));
            at = found + needle.length;
        }
        out = result;
    }
    return out;
}

module.exports = { parseVocabulary, vocabularyPrompt, applyReplacements, MAX_PROMPT_CHARS };
