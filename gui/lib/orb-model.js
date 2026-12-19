const { DEFAULT_CONTROL_INK, normalizeColor, mixHex, withAlpha } = require("./control-color");

function blob(color, ink, spec) {
    const light = mixHex(color, ink, spec.white);
    const mid = mixHex(color, ink, Math.min(0.94, spec.white * 0.72));
    return {
        key: spec.key,
        left: spec.left,
        top: spec.top,
        size: spec.size,
        radius: spec.size / 2,
        radial: spec.size / 2,
        cx: 0.42,
        cy: 0.35,
        loop: spec.loop,
        gradient: /** @type {HexColor[]} */ ([
            withAlpha(light, spec.alpha || 0.92),
            withAlpha(mid, (spec.alpha || 0.92) * 0.54),
            withAlpha(light, 0),
        ]),
    };
}

/**
 * Static orb layers animated by the native host's continuous `spin` loop.
 * Two layers at different speeds let their soft blobs cross and merge without
 * re-rendering the control every frame.
 */
function orbModel(accent, ink = DEFAULT_CONTROL_INK) {
    const color = normalizeColor(accent);
    const highlight = normalizeColor(ink, DEFAULT_CONTROL_INK);
    return {
        color,
        layers: [
            {
                key: "hf-orb-layer-a",
                loop: "spin:14",
                blobs: [
                    blob(color, highlight, { key: "hf-orb-a1", left: -2, top: -2, size: 30, white: 0.32 }),
                    blob(color, highlight, {
                        key: "hf-orb-a2",
                        left: 16,
                        top: 12,
                        size: 28,
                        white: 0.56,
                        loop: "blink:4.8:0.62",
                    }),
                    blob(color, highlight, { key: "hf-orb-a3", left: 4, top: 18, size: 24, white: 0.68 }),
                ],
            },
            {
                key: "hf-orb-layer-b",
                loop: "spin:9",
                blobs: [
                    blob(color, highlight, { key: "hf-orb-b1", left: 14, top: -2, size: 30, white: 0.44 }),
                    blob(color, highlight, { key: "hf-orb-b2", left: -1, top: 14, size: 26, white: 0.62 }),
                    blob(color, highlight, {
                        key: "hf-orb-b3",
                        left: 18,
                        top: 20,
                        size: 22,
                        white: 0.76,
                        loop: "blink:6.2:0.55",
                    }),
                ],
            },
        ],
    };
}

module.exports = { orbModel };
