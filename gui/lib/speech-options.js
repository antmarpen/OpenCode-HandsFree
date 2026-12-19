const FORMATS = ["mp3", "wav", "opus", "aac", "flac", "pcm"];
const MIN_RATE = 0.25;
const MAX_RATE = 4;
const RATE_STEP = 0.05;

function clampRate(value) {
    const parsed = typeof value === "string" ? Number(value.replace(",", ".").trim()) : Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return Math.min(MAX_RATE, Math.max(MIN_RATE, parsed));
}

/** Slider values are clamped and rounded so decimal steps never carry float noise. */
function snapRate(value) {
    const clamped = clampRate(value);
    return clamped === null ? null : Math.round(clamped * 100) / 100;
}

function normalizeLocalRate(value) {
    return snapRate(value) ?? 1;
}

/** Cloud speed is optional: an empty value leaves `speed` out of the request body. */
function normalizeCloudSpeed(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    return snapRate(value);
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
    RATE_STEP,
    clampRate,
    snapRate,
    normalizeLocalRate,
    normalizeCloudSpeed,
    formatOptions,
    normalizeFormat,
};
