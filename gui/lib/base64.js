// Pure encoding helpers. The Psychoscript VM does not promise Buffer or btoa/atob.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(256).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) {
    LOOKUP[ALPHABET.charCodeAt(i)] = i;
}

/**
 * Encodes `[from, to)` as base64. Chunked callers keep `from` aligned to 3 bytes
 * so only the final chunk adds padding and the joined result is identical.
 */
function encodeBase64(bytes, from = 0, to = bytes ? bytes.length : 0) {
    if (!bytes || bytes.length === 0) {
        return "";
    }
    const start = Math.max(0, Math.min(bytes.length, from));
    const end = Math.max(start, Math.min(bytes.length, to));
    if (start >= end) {
        return "";
    }
    let out = "";
    for (let i = start; i < end; i += 3) {
        const a = bytes[i];
        const b = i + 1 < end ? bytes[i + 1] : 0;
        const c = i + 2 < end ? bytes[i + 2] : 0;
        const triple = (a << 16) | (b << 8) | c;
        out += ALPHABET[(triple >> 18) & 63];
        out += ALPHABET[(triple >> 12) & 63];
        out += i + 1 < end ? ALPHABET[(triple >> 6) & 63] : "=";
        out += i + 2 < end ? ALPHABET[triple & 63] : "=";
    }
    return out;
}

function decodeBase64(text) {
    const clean = String(text || "").replace(/\s+/g, "");
    if (!clean) {
        return new Uint8Array(0);
    }
    const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
    const out = new Uint8Array(Math.max(0, Math.floor((clean.length * 3) / 4) - padding));
    let outIndex = 0;
    for (let i = 0; i < clean.length; i += 4) {
        const c0 = valueAt(clean, i);
        const c1 = valueAt(clean, i + 1);
        const c2 = valueAt(clean, i + 2);
        const c3 = valueAt(clean, i + 3);
        const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
        if (outIndex < out.length) out[outIndex++] = (triple >> 16) & 255;
        if (outIndex < out.length) out[outIndex++] = (triple >> 8) & 255;
        if (outIndex < out.length) out[outIndex++] = triple & 255;
    }
    return out;
}

function valueAt(text, index) {
    if (index >= text.length) {
        return 0;
    }
    const code = text.charCodeAt(index);
    return code < 256 ? Math.max(0, LOOKUP[code]) : 0;
}

function utf8Bytes(text) {
    const value = String(text || "");
    const bytes = [];
    for (let i = 0; i < value.length; i++) {
        let code = value.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
            const next = value.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i++;
            }
        }
        if (code <= 0x7f) {
            bytes.push(code);
        } else if (code <= 0x7ff) {
            bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code <= 0xffff) {
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        } else {
            bytes.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 0x3f),
                0x80 | ((code >> 6) & 0x3f),
                0x80 | (code & 0x3f)
            );
        }
    }
    return new Uint8Array(bytes);
}

function concatBytes(parts) {
    let length = 0;
    for (const part of parts) {
        length += part.byteLength;
    }
    const out = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.byteLength;
    }
    return out;
}

module.exports = { encodeBase64, decodeBase64, utf8Bytes, concatBytes };
