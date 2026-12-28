const ui = require("@opencode/ui");
const { readFlags } = require("../lib/flags");
const { draftTarget, resolveTarget, targetKey } = require("../lib/target");
const { draftControlTop } = require("../lib/draft-layout");
const { DEFAULT_CONTROL_INK, normalizeColor } = require("../lib/control-color");
const { resolveControlState } = require("../lib/control-state");
const { rmsToLevel } = require("../lib/meter");
const { createWaveTracker } = require("../lib/wave");
const { createOrbPixels, renderOrb } = require("../lib/orb-render");
const { renderControl, WAVE_BARS } = require("./control-pill");

const TICK_MS = 16;
// The orb is drawn in JS, so keep each frame small and leisurely: the Psychoscript
// VM aborts a run that stays busy past 250 ms without awaiting.
const ORB_SIZE = 32;
const ORB_FRAME_MS = 50;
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
    const offsets = { draft: { x: 0, y: 0 }, session: { x: 0, y: 0 } };
    let activeOffset = offsets.session;
    let dragOrigin = null;
    let moved = false;
    let cachedState = null;

    function current(props) {
        let target = resolveTarget(rt);
        // Desktop can render the new composer before delivering RouteChanged.
        if (props?.draft && !target?.draft) target = draftTarget(props, props.directory);
        if (props?.draft === false && (target?.draft || (props.sessionId && props.sessionId !== target?.id))) {
            target = null;
        }
        if (!target) {
            return { target: null, info: { visible: false, state: "hidden" } };
        }
        const flags = readFlags(rt, target);
        const runningHere = conversation.runningFor(target);
        const captureHere = runningHere || !conversation.running();
        const info = resolveControlState({
            flags,
            inputReady: status.inputReady(),
            outputReady: status.outputReady(),
            recording: captureHere && dictation.recording(),
            working: captureHere && dictation.working(),
            speaking: speech.speaking(),
            conversationRunning: runningHere,
            conversationTalking: runningHere && conversation.talking(),
            conversationSpeakingNow: runningHere && conversation.speakingNow(),
        });
        return { target, info };
    }

    function drag(event) {
        if (event.phase === "down") {
            const target = resolveTarget(rt);
            activeOffset = target && target.draft ? offsets.draft : offsets.session;
            dragOrigin = { x: activeOffset.x, y: activeOffset.y };
            moved = false;
            return;
        }
        if (!dragOrigin) return;
        const dx = event.dx || 0;
        const dy = event.dy || 0;
        if (!moved && dx * dx + dy * dy >= 25) moved = true;
        if (event.cancelled) {
            activeOffset.x = dragOrigin.x;
            activeOffset.y = dragOrigin.y;
        } else if (moved && event.phase === "move") {
            activeOffset.x = dragOrigin.x + dx;
            activeOffset.y = dragOrigin.y + dy;
        }
        if (event.phase === "up" || event.cancelled) dragOrigin = null;
        paint.Fire();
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
        paint.Fire();
    }

    const timer = setInterval(() => {
        const now = rt.System.Now();
        const dt = Math.max(0, Math.min(0.1, (now - lastTick) / 1000));
        lastTick = now;
        const previousState = cachedState?.info.state;
        cachedState = current();
        const info = cachedState.info;
        if (!info.visible) {
            waveActive = false;
            wave.reset();
            if (displayWidth !== STATE_WIDTH.idle || widthVelocity !== 0) {
                displayWidth = STATE_WIDTH.idle;
                widthVelocity = 0;
            }
            return;
        }
        // Armed and listening have the same size, so the spring won't repaint this transition.
        let needsPaint = previousState !== info.state;
        if (info.state === "recording" || info.state === "voice") {
            clock += dt;
            if (!waveActive) {
                waveActive = true;
                wave.reset();
            }
            wave.push(clock, rmsToLevel(dictation.level()));
            hovered = false;
            needsPaint = true;
        } else {
            if (waveActive) {
                waveActive = false;
                wave.reset();
            }
            if (info.state !== "listening") hovered = false;
            if (info.state === "processing") {
                clock += dt;
                needsPaint = true;
            }
        }
        const target = STATE_WIDTH[info.state] || STATE_WIDTH.idle;
        const force = (target - displayWidth) * SPRING_STIFFNESS - widthVelocity * SPRING_DAMPING;
        const widthDt = Math.max(0.001, Math.min(0.032, dt));
        widthVelocity += force * widthDt;
        displayWidth += widthVelocity * widthDt;
        if (Math.abs(target - displayWidth) < 0.08 && Math.abs(widthVelocity) < 0.08) {
            if (displayWidth !== target) {
                displayWidth = target;
                widthVelocity = 0;
                needsPaint = true;
            }
        } else {
            needsPaint = true;
        }
        if (needsPaint) paint.Fire();
    }, TICK_MS);

    const orbTimer = setInterval(() => {
        const now = rt.System.Now();
        const dt = Math.max(0, Math.min(0.1, (now - orbLast) / 1000));
        orbLast = now;
        if (!orbSurface || !orbPixels) return;
        const info = (cachedState || current()).info;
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
        clearInterval(orbTimer);
        if (orbSurface && rt.Images && typeof rt.Images.Release === "function") {
            try {
                rt.Images.Release(orbSurface);
            } catch {}
        }
    });

    function renderSlot(placement) {
        const overlay = placement === "window.overlay";
        return {
            at: placement,
            id: `floating-voice-control-${overlay ? "draft" : "session"}`,
            render(view, props) {
                // Drafts keep the control in the window overlay: the draft page cache is
                // invalidated by every plugin surface update, which makes the pill lag there.
                if (!overlay && props && props.draft) return null;
                if (!rt.Composer.Active()) return null;
                const currentValue = current(props);
                if (!currentValue.target || !currentValue.info.visible) return null;
                const draft = Boolean(currentValue.target.draft);
                if (overlay !== draft) return null;
                const offset = offsets[draft ? "draft" : "session"];
                const color = normalizeColor(rt.settings.get().controlColor);
                const ink = normalizeColor(rt.settings.get().controlInk, DEFAULT_CONTROL_INK);
                const reducedMotion = rt.App.ReducedMotion();
                const version = [
                    paint.Version(),
                    currentValue.info.state,
                    color,
                    ink,
                    offset.x,
                    offset.y,
                    targetKey(currentValue.target),
                    hovered,
                    rt.I18n.Locale().id,
                    rt.settings.version(),
                    rt.voice.Version(),
                    reducedMotion,
                    overlay ? props.width : "",
                    overlay ? props.height : "",
                    (rt.settings.get().conversation || {}).captions
                        ? (speech.caption ? speech.caption() : "") || (dictation.lastHeard ? dictation.lastHeard() : "")
                        : "",
                ].join("|");
                return view.Memo(`floating-voice-control-${placement}`, version, () => {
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
                        reducedMotion,
                    });
                    if (!node) return null;
                    const captionText = (rt.settings.get().conversation || {}).captions
                        ? (speech.caption ? speech.caption() : "") || (dictation.lastHeard ? dictation.lastHeard() : "")
                        : "";
                    const withCaption = captionText
                        ? ui.row(
                              { key: "hf-caption-row", gap: 10, align: "center" },
                              [
                                  node,
                                  ui.text(captionText, {
                                      key: "hf-caption",
                                      size: 13,
                                      weight: "regular",
                                      lineHeight: 18,
                                      color: "text-base",
                                      truncate: true,
                                      maxW: 340,
                                  }),
                              ]
                          )
                        : node;
                    if (overlay) {
                        const top = draftControlTop(props.width, props.height);
                        return ui.row(
                            {
                                key: "hf-control-layer",
                                h: 44,
                                justify: "center",
                                pin: { left: 0, right: 0, top: top + Math.min(4, offset.y) },
                            },
                            [
                                ui.row(
                                    {
                                        key: "hf-control-shift",
                                        offset: { x: offset.x, y: 0 },
                                        align: "center",
                                    },
                                    [withCaption]
                                ),
                            ]
                        );
                    }
                    return ui.row(
                        {
                            key: "hf-control-layer",
                            h: 44,
                            justify: "center",
                            pin: { left: 0, right: 0, bottom: 4 },
                        },
                        [
                            ui.row(
                                {
                                    key: "hf-control-shift",
                                    offset: { x: offset.x, y: Math.min(4, offset.y) },
                                    align: "center",
                                },
                                [withCaption]
                            ),
                        ]
                    );
                });
            },
        };
    }

    rt.ctx.AddSlot(renderSlot("composer.before"));
    rt.ctx.AddSlot(renderSlot("window.overlay"));
}

module.exports = { registerFloatingControl };
