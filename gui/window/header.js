const ui = require("@opencode/ui");
const { readFlags, setFlag, toggleFlag } = require("../lib/flags");

/** @type {UiTextProps} */
const BODY = { size: 13, weight: "regular", lineHeight: 20, color: "text-base" };
/** @type {UiTextProps} */
const MUTED = { size: 12, weight: "regular", lineHeight: 16, color: "text-muted", wrap: true };

/**
 * Controls in the session header: quick microphone and speaker toggles when configured, and a
 * gear that opens the switch popover.
 */
function registerHeader(rt, deps) {
    const { status } = deps;

    rt.ctx.AddSlot({
        id: "header",
        at: "session.header",
        order: 10,
        render: (view, props) =>
            view.Memo(
                "voice-header",
                `${rt.changed.Version()}|${rt.settings.version()}|${rt.voice.Version()}|${rt.I18n.Locale().id}|${props.sessionId}`,
                () => renderHeader(rt, status, props.sessionId)
            ),
    });

    rt.ctx.AddPopover({
        id: "voice-menu",
        title: rt.I18n.T("pill.title"),
        width: 280,
        render: (view) =>
            view.Memo(
                "voice-menu",
                `${rt.changed.Version()}|${rt.settings.version()}|${rt.voice.Version()}|${rt.I18n.Locale().id}|${rt.Sessions.Routed()?.id || ""}`,
                () => renderMenu(rt, status)
            ),
    });

    rt.Sessions.RoutedChanged.Connect(() => {
        if (rt.Popover.IsOpen("voice-menu")) rt.Popover.Close();
    });
}

function renderHeader(rt, status, sessionId) {
    const routed = rt.Sessions.Routed();
    const session = routed?.id === sessionId ? routed : rt.Sessions.Get(sessionId);
    if (!session) return null;
    const flags = readFlags(rt, session);
    const children = [];

    if (status.inputReady()) {
        children.push(
            ui.iconButton({
                key: "voice-input-toggle",
                icon: "microphone",
                label: rt.I18n.T("pill.input"),
                help: rt.I18n.T("pill.input"),
                size: "normal",
                variant: "ghost",
                pressed: flags.input,
                disabled: flags.conversation,
                onPress: () => toggleFlag(rt, session, "input"),
            })
        );
    }
    if (status.outputReady()) {
        children.push(
            ui.iconButton({
                key: "voice-output-toggle",
                icon: "read-aloud",
                label: rt.I18n.T("pill.output"),
                help: rt.I18n.T("pill.output"),
                size: "normal",
                variant: "ghost",
                pressed: flags.output,
                disabled: flags.conversation,
                onPress: () => toggleFlag(rt, session, "output"),
            })
        );
    }

    children.push(
        ui.iconButton({
            key: "voice-settings-button",
            icon: "outline-sliders",
            label: rt.I18n.T("pill.settings"),
            help: rt.I18n.T("pill.settings"),
            size: "normal",
            variant: "ghost",
            pressed: rt.Popover.IsOpen("voice-menu"),
            onPress: () => {
                if (rt.Popover.IsOpen("voice-menu")) {
                    rt.Popover.Close();
                    return;
                }
                rt.Popover.Open({
                    id: "voice-menu",
                    anchorKey: "voice-settings-button",
                    triggerKey: "voice-settings-button",
                    side: "bottom",
                    align: "end",
                    gap: 6,
                });
            },
        })
    );

    return ui.row({ key: "voice-header-controls", gap: 2, align: "center" }, children);
}

function renderMenu(rt, status) {
    const session = rt.Sessions.Routed();
    if (!session) return null;
    const flags = readFlags(rt, session);
    const locked = flags.conversation;

    function switchLine(key, icon, label, checked, disabled, onChange) {
        return ui.row(
            {
                key,
                w: "full",
                gap: 12,
                align: "center",
                justify: "between",
                px: 8,
                py: 6,
            },
            [
                ui.row({ gap: 8, align: "center", shrink: true, minW: 0 }, [
                    ui.icon(icon, { size: 14, color: "icon-base" }),
                    ui.text(label, BODY),
                ]),
                ui.switch({
                    key: `${key}-switch`,
                    label,
                    checked,
                    disabled,
                    onChange: (event) => onChange(event && event.checked === true),
                }),
            ]
        );
    }

    const rows = [
        switchLine(
            "voice-menu-input",
            "microphone",
            rt.I18n.T("pill.input"),
            status.inputReady() ? flags.input : false,
            !status.inputReady() || locked,
            (value) => setFlag(rt, session, "input", value)
        ),
        switchLine(
            "voice-menu-output",
            "read-aloud",
            rt.I18n.T("pill.output"),
            status.outputReady() ? flags.output : false,
            !status.outputReady() || locked,
            (value) => setFlag(rt, session, "output", value)
        ),
        switchLine(
            "voice-menu-conversation",
            "conversation",
            rt.I18n.T("pill.conversation"),
            flags.conversation,
            !status.inputReady() || !status.outputReady(),
            (value) => setFlag(rt, session, "conversation", value)
        ),
    ];

    if (locked) {
        rows.push(ui.text(rt.I18n.T("pill.conversationLocked"), { ...MUTED, px: 8, pb: 2 }));
    }
    rows.push(ui.divider({ key: "voice-menu-divider", my: 4 }));
    rows.push(
        ui.row(
            {
                key: "voice-menu-settings",
                role: "button",
                w: "full",
                gap: 8,
                align: "center",
                px: 8,
                py: 6,
                radius: 4,
                hover: "surface-hover",
                hoverTransition: "instant",
                onPress: () => {
                    rt.Popover.Close();
                    rt.Layout.OpenSettings("voice");
                },
            },
            [
                ui.icon("outline-sliders", { size: 16, color: "icon-base" }),
                ui.text(rt.I18n.T("pill.settings"), BODY),
            ]
        )
    );

    return ui.col(
        {
            key: "voice-menu-body",
            w: "full",
            pad: 2,
            gap: 2,
            radius: 6,
            fill: "surface-1",
            shadow: "floating",
        },
        rows
    );
}

module.exports = { registerHeader };
