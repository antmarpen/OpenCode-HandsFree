// Pure helpers for the optional external local TTS program contract.
const { inspect } = require("./wav");

/** Largest WAV a single spoken chunk may return. */
const MAX_WAV_BYTES = 8 * 1024 * 1024;
/** Base64 stdout cap with a small margin for line breaks. */
const MAX_STDOUT_BYTES = Math.ceil((MAX_WAV_BYTES * 4) / 3) + 1024;
/** Stderr is not shown, only bounded so a noisy wrapper cannot exhaust memory. */
const MAX_STDERR_BYTES = 64 * 1024;

function normalizeLocalSource(value) {
    return value === "program" || value === "server" ? value : "system";
}

function parseArgs(text) {
    const value = String(text || "").trim();
    if (!value) return [];
    const args = [];
    let current = "";
    let inArg = false;
    let quote = "";
    for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (quote) {
            if (ch === quote) {
                quote = "";
            } else if (
                quote === '"' &&
                ch === "\\" &&
                i + 1 < value.length &&
                (value[i + 1] === '"' || value[i + 1] === "\\")
            ) {
                current += value[i + 1];
                i++;
            } else {
                current += ch;
            }
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            inArg = true;
            continue;
        }
        if (/\s/.test(ch)) {
            if (inArg) {
                args.push(current);
                current = "";
                inArg = false;
            }
            continue;
        }
        current += ch;
        inArg = true;
    }
    if (quote) return null;
    if (inArg) args.push(current);
    return args;
}

function cleanBase64(text) {
    const clean = String(text || "").replace(/\s+/g, "");
    if (!clean || clean.length % 4 !== 0) return null;
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
    return clean;
}

function base64ByteLength(clean) {
    const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
    return Math.floor((clean.length * 3) / 4) - padding;
}

function validWavBytes(bytes) {
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_WAV_BYTES) return false;
    const info = inspect(bytes, false);
    return info.valid && info.dataLength > 0;
}

module.exports = {
    MAX_WAV_BYTES,
    MAX_STDOUT_BYTES,
    MAX_STDERR_BYTES,
    normalizeLocalSource,
    parseArgs,
    cleanBase64,
    base64ByteLength,
    validWavBytes,
};
