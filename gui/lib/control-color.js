const DEFAULT_CONTROL_COLOR = /** @type {HexColor} */ ("#405aff");
const DEFAULT_CONTROL_INK = /** @type {HexColor} */ ("#ffffff");

const COLOR_PRESETS = [
    { label: "settings.color.blue", value: "#405aff" },
    { label: "settings.color.graphite", value: "#202124" },
    { label: "settings.color.green", value: "#14745c" },
    { label: "settings.color.violet", value: "#8045c7" },
    { label: "settings.color.amber", value: "#b96a18" },
    { label: "settings.color.rose", value: "#b53360" },
];

const INK_PRESETS = [
    { label: "settings.color.white", value: "#ffffff" },
    { label: "settings.color.black", value: "#111111" },
];

/** @returns {HexColor} */
function normalizeColor(value, fallback = /** @type {HexColor} */ ("#405aff")) {
    if (typeof value !== "string") return fallback;
    const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (match) return /** @type {HexColor} */ (`#${match[1].toLowerCase()}`);
    const short = /^#?([0-9a-f]{3})$/i.exec(value.trim());
    if (short) {
        return /** @type {HexColor} */ (
            `#${short[1].split("").map((digit) => digit + digit).join("").toLowerCase()}`
        );
    }
    return fallback;
}

/** @returns {HexColor} */
function mixHex(a, b, amount) {
    const first = normalizeColor(a);
    const second = normalizeColor(b);
    const ratio = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    const channels = [1, 3, 5].map((index) =>
        Math.round(parseInt(first.slice(index, index + 2), 16) * (1 - ratio) +
            parseInt(second.slice(index, index + 2), 16) * ratio)
    );
    return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** @returns {HexColor} */
function withAlpha(hex, alpha) {
    const color = normalizeColor(hex);
    const value = Math.round(Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0)) * 255);
    return `${color}${value.toString(16).padStart(2, "0")}`;
}

module.exports = {
    DEFAULT_CONTROL_COLOR,
    DEFAULT_CONTROL_INK,
    COLOR_PRESETS,
    INK_PRESETS,
    normalizeColor,
    mixHex,
    withAlpha,
};
