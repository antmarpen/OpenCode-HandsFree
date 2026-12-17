const ui = require("@opencode/ui");

// For a local preview copy to gui/window and call registerMicrophonePreview(rt) from init.js.
// Simulates speech levels without accessing the microphone. Drag the button to reposition it.
function registerMicrophonePreview(rt) {
    let active = false;
    let frame = 0;
    let right = 96;
    let bottom = 140;
    let origin;
    let moved = false;
    const changed = rt.ctx.CreateSignal();
    function drag(event) {
        if (event.phase === "down") {
            origin = { right, bottom };
            moved = false;
            return;
        }
        if (!origin) return;
        const dx = event.dx || 0;
        const dy = event.dy || 0;
        if (dx * dx + dy * dy >= 25) moved = true;
        if (event.cancelled) {
            right = origin.right;
            bottom = origin.bottom;
        } else if (moved && event.phase === "move") {
            right = Math.max(12, origin.right - dx);
            bottom = Math.max(12, origin.bottom - dy);
        }
        if (event.phase === "up" || event.cancelled) origin = undefined;
        changed.Fire();
    }
    const timer = setInterval(() => {
        if (!active) return;
        frame++;
        changed.Fire();
    }, 64);
    rt.Disposing.Connect(() => clearInterval(timer));

    rt.ctx.AddSlot({
        at: "window.overlay",
        id: "microphone-preview",
        render(view) {
            if (!rt.Composer.Active() || !rt.Sessions.Routed()) return null;
            const width = rt.Layout.RegionOpen() ? rt.Layout.SideWidth() : 0;
            const pin = { right: width + right, bottom };
            const label = rt.I18n.T(active ? "command.cancel" : "pill.dictate");
            const toggle = () => {
                if (moved) return;
                active = !active;
                changed.Fire();
            };
            return view.Memo("microphone-preview", `${width}:${active}:${frame}:${right}:${bottom}`, () => {
                const button = ui.box({
                    key: "preview-mic", role: "button", focusable: true, label,
                    fill: "accent", w: 42, h: 42, radius: 21, center: true,
                    onDrag: drag, cursor: "grab", onPress: toggle,
                }, [ui.icon(active ? "voice-cancel" : "microphone", {
                    size: 22, color: "icon-on-accent",
                })]);
                const children = [];
                if (active) {
                    const bars = [];
                    for (let i = 0; i < 50; i++) {
                        const x = i + frame;
                        const amplitude = Math.pow(Math.sin(x * 0.125), 4);
                        const h = 2 + 2 * Math.round(9 * amplitude * (0.25 + 0.75 * Math.abs(Math.sin(x * 1.4))));
                        bars.push(ui.box({ key: `bar-${i}`, w: 2, h, radius: 1, fill: "text-base" }, []));
                    }
                    children.push(ui.row({
                        gap: 1, align: "center", h: 38, px: 12, radius: 19,
                        fill: "surface-1", border: "border-weak",
                    }, bars));
                }
                children.push(button);
                return ui.row({ key: "hf-orb", label: "hf-orb", pin, gap: 6, align: "center" }, children);
            });
        },
    });
}

module.exports = { registerMicrophonePreview };
