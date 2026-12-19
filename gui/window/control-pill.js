const ui = require("@opencode/ui");
const { normalizeColor } = require("../lib/control-color");
const { renderOrb } = require("./control-orb");

const WAVE_BARS = 32;

function waveNode(heights, key, ink) {
    const bars = [];
    for (let index = 0; index < WAVE_BARS; index++) {
        bars.push(
            ui.box({
                key: `${key}-bar-${index}`,
                w: 3,
                h: Array.isArray(heights) ? heights[index] || 2 : 2,
                radius: 1.5,
                fill: ink,
            })
        );
    }
    return ui.row(
        {
            key,
            grow: 1,
            minW: 0,
            h: 24,
            gap: 2,
            align: "center",
            justify: "center",
            enter: "fade scale",
            exit: "fade scale",
        },
        bars
    );
}

function processingHeights(seconds) {
    const bases = [12, 20, 16, 10];
    const time = Number.isFinite(seconds) ? seconds : 0;
    return bases.map((base, index) => {
        const pulse = 0.5 + 0.5 * Math.sin(time * 7 - index * 0.55);
        return Math.round(6 + base * (0.45 + 0.55 * pulse));
    });
}

function processingNode(seconds, ink) {
    const heights = processingHeights(seconds);
    const bars = heights.map((height, index) =>
        ui.box({
            key: `hf-processing-bar-${index}`,
            w: 4,
            h: height,
            radius: 2,
            fill: ink,
        })
    );
    return ui.box(
        {
            key: "hf-processing-animation",
            w: 44,
            h: 44,
            center: true,
            offset: { x: 7, y: 0 },
        },
        [ui.row({ key: "hf-processing-bars", gap: 3, h: 24, align: "center" }, bars)]
    );
}

function pressBox(rt, actions, opts, interactive) {
    const label = rt.I18n.T(opts.labelKey);
    /** @type {UiBoxProps} */
    const props = {
        key: opts.key,
        w: opts.w || 44,
        h: 44,
        center: true,
        offset: opts.offset,
        enter: "fade scale",
        exit: "fade scale",
    };
    if (interactive) {
        props.role = "button";
        props.focusable = true;
        props.label = label;
        props.help = label;
        props.cursor = "pointer";
        props.onPress = opts.onPress;
        props.onDrag = actions.drag;
    }
    return ui.box(props, opts.children);
}

/**
 * Renders one visual state of the floating voice control. All visible ink is
 * native ui nodes; colors derive from the selected primary and secondary colors.
 */
function renderControl(rt, deps) {
    const {
        info,
        color,
        seconds: clock,
        heights,
        width,
        hovered,
        onHover,
        actions,
        reducedMotion,
        orbSurface,
    } = deps;
    const ink = normalizeColor(deps.ink, "#ffffff");
    const interactive = deps.interactive !== false;
    const state = info.state;
    const animationSeconds = reducedMotion ? 0 : (clock || 0);
    const title = {
        idle: rt.I18n.T("pill.dictate"),
        armed: rt.I18n.T("pill.conversation"),
        listening: rt.I18n.T("pill.conversation"),
        voice: rt.I18n.T("pill.conversation"),
        recording: rt.I18n.T("pill.recording"),
        processing: rt.I18n.T("pill.working"),
        playing: rt.I18n.T("pill.stopSpeaking"),
    }[state];

    const root = (extra, children) =>
        ui.box(
            {
                key: "hf-control",
                label: rt.I18n.T("pill.title"),
                h: 44,
                radius: 22,
                fill: color,
                align: "center",
                gap: 0,
                clip: 22,
                onDrag: interactive ? actions.drag : undefined,
                ...extra,
                w: typeof width === "number" ? width : extra.w,
            },
            children
        );

    if (state === "idle" || state === "armed") {
        const icon = state === "armed" ? "conversation" : "microphone";
        /** @type {UiBoxProps} */
        const props = { w: 44, center: true };
        if (interactive) {
            props.role = "button";
            props.focusable = true;
            props.label = title;
            props.help = title;
            props.cursor = "grab";
            props.onPress = actions.primary;
        }
        return root(props, [ui.icon(icon, { size: 22, color: ink })]);
    }

    if (state === "listening") {
        const children = orbSurface
            ? [
                  ui.surface({
                      key: "hf-orb-surface",
                      pin: { left: 0, top: 0 },
                      w: 44,
                      h: 44,
                      radius: 22,
                      image: orbSurface,
                      fit: "cover",
                  }),
              ]
            : renderOrb(color, ink, 44, reducedMotion);
        if (interactive && hovered) {
            children.push(
                ui.box(
                    {
                        key: "hf-hover-cancel",
                        pin: { left: 0, top: 0 },
                        w: 44,
                        h: 44,
                        center: true,
                        radius: 22,
                        fill: "#00000030",
                        enter: "fade",
                        exit: "fade",
                    },
                    [
                        ui.box(
                            { key: "hf-hover-cross", enter: "scale spring:0.25", exit: "scale" },
                            [ui.icon("voice-cancel", { size: 20, color: ink })]
                        ),
                    ]
                )
            );
        }
        if (interactive) {
            children.push(
                ui.box({
                    key: "hf-orb-hit",
                    pin: { left: 0, top: 0 },
                    w: 44,
                    h: 44,
                    radius: 22,
                    fill: "#00000000",
                    role: "button",
                    focusable: true,
                    label: title,
                    help: title,
                    cursor: "grab",
                    onPress: actions.primary,
                    onDrag: actions.drag,
                    onHover: onHover,
                })
            );
        }
        return root({ w: 44, justify: "center" }, [
            ui.box(
                {
                    key: "hf-orb-circle",
                    w: 44,
                    h: 44,
                    radius: 22,
                    clip: 22,
                    fill: color,
                    center: true,
                    onDrag: interactive ? actions.drag : undefined,
                },
                children
            ),
        ]);
    }

    if (state === "recording") {
        return root({ w: 252 }, [
            pressBox(
                rt,
                actions,
                {
                    key: "hf-main",
                    labelKey: "pill.dictate",
                    onPress: actions.primary,
                    children: [ui.icon("microphone", { size: 22, color: ink })],
                },
                interactive
            ),
            waveNode(heights, "hf-wave", ink),
            pressBox(
                rt,
                actions,
                {
                    key: "hf-end",
                    labelKey: "command.cancel",
                    onPress: actions.cancel,
                    children: [ui.icon("voice-cancel", { size: 19, color: ink })],
                },
                interactive
            ),
        ]);
    }

    if (state === "voice") {
        return root({ w: 226, pl: 12 }, [
            waveNode(heights, "hf-wave", ink),
            pressBox(
                rt,
                actions,
                {
                    key: "hf-end",
                    labelKey: "command.cancel",
                    onPress: actions.cancel,
                    children: [ui.icon("voice-cancel", { size: 19, color: ink })],
                },
                interactive
            ),
        ]);
    }

    if (state === "processing") {
        return root({ w: 94, justify: "between" }, [
            processingNode(animationSeconds, ink),
            pressBox(
                rt,
                actions,
                {
                    key: "hf-end",
                    labelKey: "command.stop",
                    onPress: actions.cancel,
                    children: [ui.icon("voice-stop", { size: 19, color: ink })],
                },
                interactive
            ),
        ]);
    }

    if (state === "playing") {
        return root({ w: 88, justify: "between" }, [
            pressBox(
                rt,
                actions,
                {
                    key: "hf-main",
                    labelKey: "command.stopSpeaking",
                    offset: { x: 2.7, y: 0 },
                    onPress: actions.stop,
                    children: [ui.icon("read-aloud", { size: 22, color: ink })],
                },
                interactive
            ),
            pressBox(
                rt,
                actions,
                {
                    key: "hf-end",
                    labelKey: "command.stopSpeaking",
                    onPress: actions.stop,
                    children: [ui.icon("voice-stop", { size: 19, color: ink })],
                },
                interactive
            ),
        ]);
    }

    return null;
}

module.exports = { renderControl, processingHeights, WAVE_BARS };
