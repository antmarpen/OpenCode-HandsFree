const FORMATS = ["mp3", "wav", "opus", "aac", "flac", "pcm"];
const MIN_RATE = 0.25;
const MAX_RATE = 4;

function clampRate(value) {
    const parsed = typeof value === "string" ? Number(value.replace(",", ".").trim()) : Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return Math.min(MAX_RATE, Math.max(MIN_RATE, parsed));
}

function normalizeLocalRate(value) {
    return clampRate(value) ?? 1;
}

/** Cloud speed is optional: an empty value leaves `speed` out of the request body. */
function normalizeCloudSpeed(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    return clampRate(value);
}

function formatOptions() {
    return FORMATS.map((value) => ({ value, label: value }));
}

function normalizeFormat(value) {
    const format = String(value || "").toLowerCase();
    return FORMATS.includes(format) ? format : "mp3";
}

module.exports = {
    FORMATS,
    MIN_RATE,
    MAX_RATE,
    clampRate,
    normalizeLocalRate,
    normalizeCloudSpeed,
    formatOptions,
    normalizeFormat,
};
