const ui = require("@opencode/ui");
const { readFlags } = require("../lib/flags");
const { DEFAULT_CONTROL_INK, normalizeColor } = require("../lib/control-color");
const { resolveControlState } = require("../lib/control-state");
const { rmsToLevel } = require("../lib/meter");
const { createWaveTracker } = require("../lib/wave");
const { createOrbPixels, renderOrb } = require("../lib/orb-render");
const { renderControl, WAVE_BARS } = require("./control-pill");

const TICK_MS = 33;
const WIDTH_FRAME_MS = 16;
const ORB_SIZE = 64;
const ORB_FRAME_MS = 24;
/** Extra lift above the composer slot's 8 pt bottom margin. */
const BASE_LIFT = 4;
const STATE_WIDTH = {
    idle: 44,
    armed: 44,
    listening: 44,
    recording: 252,
    voice: 226,
    processing: 94,
    playing: 88,
};
const SPRING_STIFFNESS = 220;
const SPRING_DAMPING = 27;

function registerFloatingControl(rt, deps) {
    const { dictation, conversation, status, speech, stop } = deps;
    const paint = rt.ctx.CreateSignal();
    const wave = createWaveTracker(WAVE_BARS);
    let clock = 0;
    let lastTick = rt.System.Now();
    let waveActive = false;
    let hovered = false;
    let orbSurface = null;
    let orbPixels = null;
    try {
        if (rt.Images && typeof rt.Images.CreateSurface === "function") {
            orbSurface = rt.Images.CreateSurface(ORB_SIZE, ORB_SIZE);
            if (orbSurface) orbPixels = createOrbPixels(ORB_SIZE);
        }
    } catch {}
    let orbClock = 0;
    let orbLast = rt.System.Now();
    let orbActive = false;
    let orbRenderedKey = "";
    let displayWidth = STATE_WIDTH.idle;
    let widthVelocity = 0;
    let widthLast = rt.System.Now();
    const offset = { x: 0, y: 0 };
    let dragOrigin = null;
    let moved = false;

    function current() {
        const session = rt.Sessions.Routed();
        if (!session) {
            return { session: null, info: { visible: false, state: "hidden" } };
        }
        const flags = readFlags(rt, session);
        const info = resolveControlState({
            flags,
            inputReady: status.inputReady(),
            outputReady: status.outputReady(),
            recording: dictation.recording(),
            working: dictation.working(),
            speaking: speech.speaking(),
            conversationRunning: conversation.running(),
            conversationTalking: conversation.talking(),
            conversationSpeakingNow: conversation.speakingNow(),
        });
        return { session, info };
    }

    function drag(event) {
        if (event.phase === "down") {
            dragOrigin = { x: offset.x, y: offset.y };
            moved = false;
            return;
        }
        if (!dragOrigin) return;
        const dx = event.dx || 0;
        const dy = event.dy || 0;
        if (!moved && dx * dx + dy * dy >= 25) moved = true;
        if (event.cancelled) {
            offset.x = dragOrigin.x;
            offset.y = dragOrigin.y;
        } else if (moved && event.phase === "move") {
            offset.x = dragOrigin.x + dx;
            offset.y = dragOrigin.y + dy;
        }
        if (event.phase === "up" || event.cancelled) dragOrigin = null;
        rt.refresh();
    }

    function guarded(action) {
        return () => {
            if (moved) {
                moved = false;
                return;
            }
            action();
        };
    }

    function primary() {
        const info = current().info;
        if (info.state === "armed") conversation.start();
        else if (info.state === "listening") conversation.stop();
        else if (info.state === "idle" || info.state === "recording") void dictation.toggle();
        else if (info.state === "playing") stop();
    }

    function cancelOrStop() {
        if (speech.speaking()) stop();
        else if (conversation.running()) conversation.stop();
        else if (dictation.active()) dictation.cancel();
    }

    const actions = {
        drag,
        primary: guarded(primary),
        cancel: guarded(cancelOrStop),
        stop: guarded(stop),
    };

    function onHover(event) {
        const next = Boolean(event && event.entered === true);
        if (next === hovered) return;
        hovered = next;
        rt.refresh();
    }

    const timer = setInterval(() => {
        const now = rt.System.Now();
        const dt = Math.max(0, Math.min(0.1, (now - lastTick) / 1000));
        lastTick = now;
        const info = current().info;
        if (!info.visible) {
            waveActive = false;
            wave.reset();
            return;
        }
        if (info.state === "recording" || info.state === "voice") {
            clock += dt;
            if (!waveActive) {
                waveActive = true;
                wave.reset();
            }
            wave.push(clock, rmsToLevel(dictation.level()));
            hovered = false;
            paint.Fire();
        } else {
            if (waveActive) {
                waveActive = false;
                wave.reset();
            }
            if (info.state !== "listening") hovered = false;
            if (info.state === "processing") {
                clock += dt;
                paint.Fire();
            }
        }
    }, TICK_MS);

    const widthTimer = setInterval(() => {
        const now = rt.System.Now();
        const dt = Math.max(0.001, Math.min(0.032, (now - widthLast) / 1000));
        widthLast = now;
        const info = current().info;
        if (!info.visible) {
            if (displayWidth !== STATE_WIDTH.idle || widthVelocity !== 0) {
                displayWidth = STATE_WIDTH.idle;
                widthVelocity = 0;
            }
            return;
        }
        const target = STATE_WIDTH[info.state] || STATE_WIDTH.idle;
        const force = (target - displayWidth) * SPRING_STIFFNESS - widthVelocity * SPRING_DAMPING;
        widthVelocity += force * dt;
        displayWidth += widthVelocity * dt;
        if (Math.abs(target - displayWidth) < 0.08 && Math.abs(widthVelocity) < 0.08) {
            if (displayWidth !== target) {
                displayWidth = target;
                widthVelocity = 0;
                paint.Fire();
            }
            return;
        }
        paint.Fire();
    }, WIDTH_FRAME_MS);

    const orbTimer = setInterval(() => {
        const now = rt.System.Now();
        const dt = Math.max(0, Math.min(0.1, (now - orbLast) / 1000));
        orbLast = now;
        if (!orbSurface || !orbPixels) return;
        const info = current().info;
        if (!info.visible || info.state !== "listening") {
            orbActive = false;
            orbRenderedKey = "";
            return;
        }
        if (!orbActive) {
            orbActive = true;
            orbClock = 0;
            orbRenderedKey = "";
        }
        const color = normalizeColor(rt.settings.get().controlColor);
        const ink = normalizeColor(rt.settings.get().controlInk, DEFAULT_CONTROL_INK);
        const reduced = rt.App.ReducedMotion();
        const key = reduced ? `${color}|${ink}|still` : color;
        if (reduced) {
            if (key === orbRenderedKey) return;
            renderOrb(orbPixels, ORB_SIZE, 0.9, color, ink);
            orbRenderedKey = key;
        } else {
            orbClock += dt;
            renderOrb(orbPixels, ORB_SIZE, 0.9 + orbClock, color, ink);
        }
        rt.Images.UpdateRgba(orbSurface, orbPixels, ORB_SIZE, ORB_SIZE);
    }, ORB_FRAME_MS);

    rt.Disposing.Connect(() => {
        clearInterval(timer);
        clearInterval(widthTimer);
        clearInterval(orbTimer);
        if (orbSurface && rt.Images && typeof rt.Images.Release === "function") {
            try {
                rt.Images.Release(orbSurface);
            } catch {}
        }
    });

    rt.ctx.AddSlot({
        at: "composer.before",
        id: "floating-voice-control",
        render(view) {
            if (!rt.Composer.Active()) return null;
            const currentValue = current();
            if (!currentValue.session || !currentValue.info.visible) return null;
            const color = normalizeColor(rt.settings.get().controlColor);
            const ink = normalizeColor(rt.settings.get().controlInk, DEFAULT_CONTROL_INK);
            const version = [
                paint.Version(),
                currentValue.info.state,
                color,
                ink,
                offset.x,
                offset.y,
                currentValue.session.id,
                hovered,
                rt.I18n.Locale().id,
                rt.settings.version(),
                rt.voice.Version(),
            ].join("|");
            return view.Memo("floating-voice-control", version, () => {
                const node = renderControl(rt, {
                    info: currentValue.info,
                    color,
                    ink,
                    seconds: clock,
                    heights: wave.heights(clock),
                    width: displayWidth,
                    orbSurface,
                    hovered: currentValue.info.state === "listening" && hovered,
                    onHover,
                    actions,
                    reducedMotion: rt.App.ReducedMotion(),
                });
                if (!node) return null;
                return ui.row(
                    {
                        key: "hf-control-layer",
                        h: 44,
                        justify: "center",
                        pin: { left: 0, right: 0, bottom: Math.max(0, BASE_LIFT - offset.y) },
                    },
                    [
                        ui.row(
                            { key: "hf-control-shift", offset: { x: offset.x, y: 0 }, align: "center" },
                            [node]
                        ),
                    ]
                );
            });
        },
    });
}

module.exports = { registerFloatingControl };
