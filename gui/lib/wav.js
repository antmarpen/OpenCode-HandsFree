// Pure helpers over the 16 kHz mono PCM WAV produced by the host's Audio capture.

function ascii(view, offset, length) {
    let out = "";
    for (let i = 0; i < length; i++) {
        out += String.fromCharCode(view.getUint8(offset + i));
    }
    return out;
}

/** Scans the peak of a byte range inside the data chunk, for chunked inspection. */
function scanPeak(bytes, info, from = 0, to = info ? info.dataLength : 0) {
    if (!bytes || !info || !info.valid) return 0;
    if (info.bitsPerSample !== 16 && info.bitsPerSample !== 8) return 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = info.dataOffset + Math.max(0, Math.floor(from));
    const limit = info.dataOffset + Math.min(info.dataLength, Math.max(0, Math.floor(to)));
    if (limit <= start) return 0;
    let peak = 0;
    if (info.bitsPerSample === 16) {
        const end = start + Math.floor((limit - start) / 2) * 2;
        for (let position = start; position < end; position += 2) {
            const sample = Math.abs(view.getInt16(position, true));
            if (sample > peak) peak = sample;
        }
        return peak / 32768;
    }
    for (let position = start; position < limit; position++) {
        const sample = Math.abs(view.getInt8(position));
        if (sample > peak) peak = sample;
    }
    return peak / 128;
}

function inspect(bytes, scanPeakEnabled = true) {
    if (!bytes || bytes.byteLength < 44) {
        return { valid: false, duration: 0, peak: 0 };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (ascii(view, 0, 4) !== "RIFF" || ascii(view, 8, 4) !== "WAVE") {
        return { valid: false, duration: 0, peak: 0 };
    }
    let offset = 12;
    let audioFormat = 1;
    let channels = 1;
    let sampleRate = 16000;
    let bitsPerSample = 16;
    let dataOffset = -1;
    let dataLength = 0;
    while (offset + 8 <= bytes.byteLength) {
        const id = ascii(view, offset, 4);
        const size = view.getUint32(offset + 4, true);
        const body = offset + 8;
        if (id === "fmt " && size >= 16 && body + 16 <= bytes.byteLength) {
            audioFormat = view.getUint16(body, true);
            channels = Math.max(1, view.getUint16(body + 2, true));
            sampleRate = view.getUint32(body + 4, true);
            bitsPerSample = view.getUint16(body + 14, true);
        } else if (id === "data") {
            dataOffset = body;
            dataLength = Math.min(size, bytes.byteLength - body);
            break;
        }
        offset = body + size + (size % 2);
    }
    if (dataOffset < 0 || sampleRate <= 0 || bitsPerSample <= 0) {
        return { valid: false, duration: 0, peak: 0 };
    }
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = Math.max(1, channels * bytesPerSample);
    const frames = Math.floor(dataLength / blockAlign);
    const duration = frames / sampleRate;
    const info = {
        valid: true,
        audioFormat,
        channels,
        sampleRate,
        bitsPerSample,
        dataOffset,
        dataLength,
        duration,
        peak: 0,
    };
    if (scanPeakEnabled) info.peak = scanPeak(bytes, info);
    return info;
}

function writeHeader(info, dataLength) {
    const header = new Uint8Array(44);
    const view = new DataView(header.buffer);
    const blockAlign = Math.max(1, info.channels * (info.bitsPerSample / 8));
    const byteRate = info.sampleRate * blockAlign;
    const put = (offset, text) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    put(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    put(8, "WAVE");
    put(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, info.audioFormat || 1, true);
    view.setUint16(22, info.channels, true);
    view.setUint32(24, info.sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, info.bitsPerSample, true);
    put(36, "data");
    view.setUint32(40, dataLength, true);
    return header;
}

/** Returns a copy of the audio between two points in seconds. */
function slice(bytes, startSeconds, endSeconds) {
    const info = inspect(bytes, false);
    if (!info.valid) {
        return new Uint8Array(0);
    }
    const blockAlign = Math.max(1, info.channels * (info.bitsPerSample / 8));
    const start = Math.max(0, Math.min(info.duration, Number.isFinite(startSeconds) ? startSeconds : 0));
    const end = Math.max(start, Math.min(info.duration, Number.isFinite(endSeconds) ? endSeconds : info.duration));
    const startSample = Math.min(
        info.dataLength,
        Math.floor(start * info.sampleRate) * blockAlign
    );
    const endSample = Math.min(
        info.dataLength,
        Math.floor(end * info.sampleRate) * blockAlign
    );
    const rawLength = Math.max(0, endSample - startSample);
    const rawLengthAligned = rawLength - (rawLength % blockAlign);
    if (rawLengthAligned <= 0) {
        return new Uint8Array(0);
    }
    const header = writeHeader(info, rawLengthAligned);
    const out = new Uint8Array(44 + rawLengthAligned);
    out.set(header, 0);
    out.set(bytes.subarray(info.dataOffset + startSample, info.dataOffset + startSample + rawLengthAligned), 44);
    return out;
}

/** Fixes streaming WAV headers with unknown sizes and verifies the audio chunk. */
function normalizeWav(bytes) {
    if (!bytes || bytes.byteLength < 44) return null;
    const out = new Uint8Array(bytes.byteLength);
    out.set(bytes);
    const view = new DataView(out.buffer);
    if (ascii(view, 0, 4) !== "RIFF" || ascii(view, 8, 4) !== "WAVE") return null;
    view.setUint32(4, out.byteLength - 8, true);
    let offset = 12;
    let found = false;
    while (offset + 8 <= out.byteLength) {
        const id = ascii(view, offset, 4);
        const size = view.getUint32(offset + 4, true);
        const body = offset + 8;
        if (id === "data") {
            const actual = out.byteLength - body;
            if (actual <= 0) return null;
            if (size > actual) view.setUint32(offset + 4, actual, true);
            found = true;
            break;
        }
        if (size > out.byteLength - body) return null;
        offset = body + size + (size % 2);
    }
    if (!found) return null;
    const info = inspect(out, false);
    return info.valid && info.dataLength > 0 ? out : null;
}

module.exports = { inspect, scanPeak, slice, normalizeWav };
