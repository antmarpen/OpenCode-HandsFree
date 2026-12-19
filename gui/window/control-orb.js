const ui = require("@opencode/ui");
const { orbModel } = require("../lib/orb-model");

/** Native liquid-light layers clipped inside the 44 px circle. */
function renderOrb(color, ink, size = 44, reducedMotion = false) {
    const model = orbModel(color, ink);
    return model.layers.map((layer) =>
        ui.box(
            {
                key: layer.key,
                pin: { left: 0, top: 0 },
                w: size,
                h: size,
                loop: reducedMotion ? undefined : layer.loop,
            },
            layer.blobs.map((item) =>
                ui.box(
                    {
                        key: item.key,
                        pin: { left: item.left, top: item.top },
                        w: item.size,
                        h: item.size,
                        radius: item.radius,
                        gradient: item.gradient,
                        radial: item.radial,
                        cx: item.cx,
                        cy: item.cy,
                        loop: reducedMotion ? undefined : item.loop,
                    },
                    []
                )
            )
        )
    );
}

module.exports = { renderOrb };
