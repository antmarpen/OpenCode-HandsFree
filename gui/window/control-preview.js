const { DEFAULT_CONTROL_INK, normalizeColor } = require("../lib/control-color");
const { renderControl, WAVE_BARS } = require("./control-pill");

const PREVIEW_ACTIONS = {
    drag() {},
    primary() {},
    cancel() {},
    stop() {},
};

const PREVIEW_HEIGHTS = Array.from({ length: WAVE_BARS }, (_, index) => {
    const envelope = 0.45 + 0.55 * Math.abs(Math.sin((index + 1) * 0.42));
    const ripple = 0.8 + 0.2 * Math.sin(index * 1.7);
    return Math.max(3, Math.round(22 * envelope * ripple));
});

/** Renders the full recording pill with the current colors, without live actions. */
function renderControlPreview(rt, options) {
    const color = normalizeColor(options && options.color);
    const ink = normalizeColor(options && options.ink, DEFAULT_CONTROL_INK);
    return renderControl(rt, {
        info: { state: "recording", visible: true },
        color,
        ink,
        seconds: 0,
        heights: PREVIEW_HEIGHTS,
        width: 252,
        hovered: false,
        onHover() {},
        actions: PREVIEW_ACTIONS,
        reducedMotion: true,
        interactive: false,
    });
}

module.exports = { renderControlPreview, PREVIEW_HEIGHTS };
