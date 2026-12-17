const FORMATS = ["mp3", "wav", "opus", "aac", "flac", "pcm"];

function formatOptions() {
    return FORMATS.map((value) => ({ value, label: value }));
}

function normalizeFormat(value) {
    const format = String(value || "").toLowerCase();
    return FORMATS.includes(format) ? format : "mp3";
}

module.exports = { FORMATS, formatOptions, normalizeFormat };
