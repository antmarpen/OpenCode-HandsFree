const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadCommonJs(file) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(require.resolve(file), "utf8"), {
        module,
        require,
    });
    return module.exports;
}

test("floating control shares composer placement with independent draft and session drags", () => {
    const source = fs.readFileSync(require.resolve("../gui/window/floating-control.js"), "utf8");
    const module = { exports: {} };
    const slots = [];
    const signals = [];
    const timers = [];
    let now = 100;
    let level = 0.5;
    let targetReads = 0;
    let reducedMotionReads = 0;
    let lastControlProps;
    const ui = { row: (props, children) => ({ props, children }) };
    const imports = {
        "@opencode/ui": ui,
        "../lib/flags": { readFlags: () => ({ input: true, conversation: conversationEnabled }) },
        "../lib/target": { ...loadCommonJs("../gui/lib/target"), resolveTarget: (rt) => { targetReads++; return rt.target; } },
        "../lib/control-color": loadCommonJs("../gui/lib/control-color"),
        "../lib/control-state": loadCommonJs("../gui/lib/control-state"),
        "../lib/meter": { rmsToLevel: (value) => value },
        "../lib/wave": loadCommonJs("../gui/lib/wave"),
        "../lib/orb-render": { createOrbPixels: () => [], renderOrb() {} },
        "./control-pill": { WAVE_BARS: 4, renderControl: (_rt, props) => (lastControlProps = props) },
    };
    vm.runInNewContext(source, {
        module,
        require: (name) => imports[name],
        setInterval: (callback) => (timers.push(callback), timers.length),
        clearInterval() {},
    });
    const handlers = {};
    const rt = {
        target: { draft: true, id: "", serverId: "local", directory: "C:\\work" },
        ctx: {
            CreateSignal: () => ({ Fire: () => signals.push("paint"), Version: () => signals.length }),
            AddSlot: (slot) => slots.push(slot),
        },
        System: { Now: () => now },
        Images: {},
        Disposing: { Connect: (handler) => (handlers.dispose = handler) },
        Composer: { Active: () => true },
        settings: { get: () => ({ controlColor: "blue" }), version: () => 1 },
        voice: { Version: () => 1 },
        I18n: { Locale: () => ({ id: "en" }) },
        App: { ReducedMotion: () => (reducedMotionReads++, false) },
        refresh() { assert.fail("drag and hover should only repaint the floating control"); },
    };
    let conversationEnabled = false;
    const deps = {
        dictation: { recording: () => true, working: () => false, level: () => level },
        conversation: {
            running: () => conversationEnabled,
            runningFor: (target) => conversationEnabled && target.id === "ses_1",
            talking: () => false,
            speakingNow: () => false,
        },
        status: { inputReady: () => true, outputReady: () => true },
        speech: { speaking: () => false },
        stop() {},
    };
    module.exports.registerFloatingControl(rt, deps);
    assert.deepEqual(slots.map((slot) => slot.at), ["composer.before"]);
    const memo = (slot, props) => slot.render({ Memo: (_key, _version, render) => render() }, props);
    const draftNode = memo(slots[0], { draft: true });
    assert.equal(draftNode.props.pin.bottom, 4);
    assert.equal(draftNode.children[0].props.offset.y, 0);
    assert.equal(reducedMotionReads, 1, "ReducedMotion is read before Memo");
    for (let tick = 0; tick < 16; tick++) {
        now += 16;
        const paintsBeforeTick = signals.length;
        timers[0]();
        assert.equal(signals.length - paintsBeforeTick, 1, "wave and width animation share one repaint per tick");
    }
    memo(slots[0]);
    assert.ok(lastControlProps.heights.some((height) => height > 2), "draft timer updates rendered wave heights");
    const control = draftNode.children[0].children[0];
    const beforeDrag = signals.length;
    control.actions.drag({ phase: "down" });
    control.actions.drag({ phase: "move", dx: 9, dy: 12 });
    assert.deepEqual(signals.slice(beforeDrag), ["paint"]);
    const movedDraft = memo(slots[0]);
    assert.equal(movedDraft.props.pin.bottom, 4);
    assert.equal(movedDraft.children[0].props.offset.y, 4, "positive draft drag is capped at four");
    assert.equal(movedDraft.children[0].props.offset.x, 9);
    control.actions.drag({ phase: "up", dx: 9, dy: 12 });
    control.onHover({ entered: true });
    rt.target = { draft: false, id: "ses_1", serverId: "local" };
    const sessionNode = memo(slots[0]);
    assert.equal(sessionNode.props.pin.bottom, 4, "draft drag offset does not displace the session control");
    assert.equal(sessionNode.children[0].props.offset.x, 0);
    assert.equal(sessionNode.children[0].props.offset.y, 0);
    const sessionControl = sessionNode.children[0].children[0];
    const sessionSignals = signals.length;
    sessionControl.actions.drag({ phase: "down" });
    sessionControl.actions.drag({ phase: "move", dx: -6, dy: -9 });
    assert.deepEqual(signals.slice(sessionSignals), ["paint"]);
    const movedSession = memo(slots[0]);
    assert.equal(movedSession.props.pin.bottom, 4);
    assert.equal(movedSession.children[0].props.offset.x, -6);
    assert.equal(movedSession.children[0].props.offset.y, -9);
    sessionControl.actions.drag({ phase: "up", dx: -6, dy: -9 });
    level = 1;
    for (let tick = 0; tick < 16; tick++) {
        now += 16;
        timers[0]();
    }
    memo(slots[0]);
    assert.ok(lastControlProps.heights.some((height) => height > 2), "session timer updates rendered wave heights");
    conversationEnabled = true;
    memo(slots[0], { draft: false, sessionId: "ses_1" });
    assert.equal(lastControlProps.info.state, "listening");
    for (let tick = 0; tick < 100; tick++) {
        now += 16;
        timers[0]();
    }
    memo(slots[0], { draft: true, directory: "C:\\work" });
    assert.equal(lastControlProps.info.state, "armed", "draft renders before the route event arrives");
    rt.target = { draft: true, id: "", serverId: "local", directory: "C:\\work" };
    const beforeSwitch = signals.length;
    now += 16;
    timers[0]();
    assert.equal(signals.length, beforeSwitch + 1, "same-width state change requests a repaint");
    now += 16;
    timers[0]();
    assert.equal(signals.length, beforeSwitch + 1, "inactive draft does not repaint continuously");
    const restoredDraft = memo(slots[0]);
    assert.equal(lastControlProps.info.state, "armed", "draft never inherits the previous session's listening orb");
    assert.equal(restoredDraft.children[0].props.offset.x, 9);
    assert.equal(restoredDraft.children[0].props.offset.y, 4);
    handlers.dispose();
});
