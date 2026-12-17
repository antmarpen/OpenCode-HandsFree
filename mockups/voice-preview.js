const ui = require("@opencode/ui");

// Visual experiment only. Copy to gui/window and call registerPreview(rt) from init.js.
// No microphone, network or user preferences.
function registerPreview(rt) {
    let active = true;
    let frame = 0;
    const changed = rt.ctx.CreateSignal();
    const timer = setInterval(() => {
        if (!active) return;
        frame++;
        changed.Fire();
    }, 75);
    rt.Disposing.Connect(() => clearInterval(timer));

    function render(id, placement, count) {
        const bars = [];
        for (let i = 0; i < count; i++) {
            const x = i + frame;
            const envelope = Math.pow(Math.sin(x * 0.12), 4);
            const h = 2 + 2 * Math.round(8 * envelope * (0.25 + 0.75 * Math.abs(Math.sin(x * 1.4))));
            bars.push(ui.box({ key: `bar-${i}`, w: 2, h, radius: 1, fill: "text-base" }, []));
        }
        return ui.row({
            key: id, label: id, align: "center", gap: 8,
            pl: 10, pr: 3, h: 32, radius: 9, fill: "surface-1", border: "border-weak",
            ...placement,
        }, [
            ui.icon("conversation", { size: 18, color: "accent" }),
            ui.row({ gap: 1, align: "center", h: 20 }, bars),
            ui.iconButton({
                key: `${id}-close`, icon: "voice-cancel", size: "small",
                label: rt.I18n.T("command.cancel"), color: "status-danger",
                onPress: () => { active = false; changed.Fire(); },
            }),
        ]);
    }

    rt.ctx.AddComposerPill({
        id: "voice-preview-menu", order: 89,
        show: () => active ? { label: rt.I18n.T("pill.title"), title: rt.I18n.T("pill.title") } : null,
        renderMenu: (view) => view.Memo("preview-menu", frame,
            () => render("hf-menu", {
                justify: "between", fill: "bg-base", borderWidth: 0,
            }, 64)),
    });
    rt.ctx.AddSlot({
        at: "window.overlay", id: "voice-preview-floating",
        render: (view) => active && rt.Composer.Active()
            ? view.Memo("preview-floating", frame, () => render("hf-floating", {
                pin: { bottom: 124, right: 24 },
            }, 64))
            : null,
    });
    rt.ctx.AddSlot({
        at: "session.header", id: "voice-preview-header", order: 9,
        render: (view, props) => active ? view.Memo("preview-header", `${frame}:${props.compact}`,
            () => render("hf-header", {}, props.compact ? 24 : 64)) : null,
    });
}

module.exports = { registerPreview };
