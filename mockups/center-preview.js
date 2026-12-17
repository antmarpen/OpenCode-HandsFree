const ui = require("@opencode/ui");

// Copy into gui/window and register from init.js for a local layout test.
// Visual probe only: never starts capture or sends a transcript.
function registerCenterPreview(rt) {
    const changed = rt.ctx.CreateSignal();
    let active = false;
    let shift = { x: 0, y: 0 };
    let start = shift;
    let moved = false;
    let frame = 0;
    const timer = setInterval(() => {
        if (active) {
            frame++;
            changed.Fire();
        }
    }, 64);
    rt.Disposing.Connect(() => clearInterval(timer));
    function drag(event) {
        if (event.phase === "down") {
            start = shift;
            moved = false;
        } else if (event.cancelled) {
            shift = start;
        } else if (event.phase === "move") {
            const dx = event.dx || 0;
            const dy = event.dy || 0;
            if (dx * dx + dy * dy > 25) moved = true;
            if (moved) shift = { x: start.x + dx, y: start.y + dy };
        }
        changed.Fire();
    }
    rt.ctx.AddSlot({
        at: "window.overlay", id: "center-preview",
        render(view) {
            if (!rt.Composer.Active() || !rt.Sessions.Routed()) return null;
            const right = rt.Layout.RegionOpen() ? rt.Layout.SideWidth() : 0;
            return view.Memo("hf-center", `${right}:${active}:${frame}:${shift.x}:${shift.y}`, () => {
                const children = [ui.icon("microphone", { size: 22, color: "icon-on-accent" })];
                if (active) {
                    const bars = [];
                    for (let i = 0; i < 50; i++) {
                        const x = i + frame;
                        const amplitude = Math.pow(Math.sin(x * 0.125), 4);
                        const h = 2 + 2 * Math.round(9 * amplitude * (0.25 + 0.75 * Math.abs(Math.sin(x * 1.4))));
                        bars.push(ui.box({ key: `bar-${i}`, w: 2, h, radius: 1, fill: "icon-on-accent" }, []));
                    }
                    children.push(ui.row({ gap: 1, align: "center", h: 22 }, bars));
                    children.push(ui.iconButton({
                        key: "cancel", label: rt.I18n.T("command.cancel"),
                        icon: "voice-cancel", color: "icon-on-accent", size: "small",
                        onPress: () => { active = false; changed.Fire(); },
                    }));
                }
                return ui.row({
                    pin: { left: 0, right, bottom: Math.max(12, 125 - shift.y) },
                    justify: "center", h: 42,
                }, [ui.row({
                    key: "hf-orb", label: "hf-orb", role: "button", focusable: true,
                    fill: "accent", w: active ? 244 : 42, h: 42, radius: 21,
                    center: true, gap: 12, layout: true, offset: { x: shift.x, y: 0 },
                    onDrag: drag, cursor: "grab",
                    onPress: () => { if (!moved && !active) { active = true; changed.Fire(); } },
                }, children)]);
            });
        },
    });
}

module.exports = { registerCenterPreview };
