const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Desktop loads the GUI as CommonJS even though the npm package uses ESM.
function load(file) {
    const module = { exports: {} };
    const source = fs.readFileSync(file, "utf8");
    const local = (id) => load(path.resolve(path.dirname(file), id + ".js"));
    new Function("require", "module", source)(local, module);
    return module.exports;
}

test("the legacy threshold separates quiet speech from background silence", () => {
    const { rmsToLevel } = load(path.resolve(__dirname, "../gui/lib/meter.js"));
    assert.equal(rmsToLevel(0), 0);
    assert.ok(rmsToLevel(0.004) < 0.22);
    assert.ok(rmsToLevel(0.008) > 0.22);
    assert.equal(rmsToLevel(1), 1);
});

test("live levels, cancel and playback controls stay independent", (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { registerPill } = load(path.resolve(__dirname, "../gui/window/pill.js"));
    const pills = {};
    const session = { id: "chat" };
    let running = true;
    let level = 0;
    let recording = true;
    let speaking = true;
    let dispose;
    let redraws = 0;
    const rt = {
        ctx: { AddComposerPill: (spec) => (pills[spec.id] = spec), CreateSignal: () => ({ Fire() { redraws++; } }) },
        Sessions: { Get: () => session, Routed: () => session },
        voice: { Get: () => ({ input: true }) },
        settings: { get: () => ({ conversation: {} }) },
        I18n: { T: (key) => key },
        Disposing: { Connect: (fn) => (dispose = fn) },
        refresh() {},
    };
    registerPill(rt, {
        dictation: {
            recording: () => recording,
            working: () => false,
            active: () => recording,
            level: () => level,
            cancel: () => (recording = false),
        },
        conversation: {
            running: () => running,
            armed: () => false,
            stop: () => { running = recording = false; },
        },
        status: { inputReady: () => true },
        speech: { speaking: () => speaking },
        stop: () => (speaking = false),
    });
    const props = { sessionId: session.id };
    const show = () => pills.voice.show(props);
    assert.equal(pills["stop-speaking"].show().label, "pill.stopGlyph");
    assert.equal(pills["stop-speaking"].show().icon, undefined);
    pills["stop-speaking"].run();
    assert.equal(running, true);
    const idle = show().label;
    assert.equal(idle.length, 64);
    level = 0.1;
    t.mock.timers.tick(250);
    assert.ok(redraws > 0);
    assert.notEqual(show().label, idle);
    assert.equal(show().label.length, idle.length);
    assert.equal(pills.cancel.show(props).label, "pill.cancelGlyph");
    pills.cancel.run(props);
    assert.equal(running, false);
    assert.equal(pills.cancel.show(props), null);
    assert.equal(show().label, "pill.microphoneGlyph");
    assert.equal(show().icon, undefined);
    recording = true;
    assert.ok(pills.cancel.show({ sessionId: "other-chat" }));
    pills.cancel.run(props);
    assert.equal(recording, false);
    dispose();
});
