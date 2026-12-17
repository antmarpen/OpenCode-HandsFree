const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCommonJs(file, mocks = {}) {
    const module = { exports: {} };
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    vm.runInNewContext(source, {
        module,
        require: (name) =>
            mocks[name] ||
            loadCommonJs(path.join(path.dirname(file), name.endsWith(".js") ? name : `${name}.js`), mocks),
        console,
    });
    return module.exports;
}

function node(kind) {
    return (props = {}, children = []) => ({ kind, props, children: Array.isArray(children) ? children : [children] });
}
const mockUi = { box: node("box"), row: node("row"), icon: node("icon"), surface: node("surface") };
const { renderControl } = loadCommonJs("gui/window/control-pill.js", { "@opencode/ui": mockUi });

const { resolveControlState } = loadCommonJs("gui/lib/control-state.js");
const { orbModel } = loadCommonJs("gui/lib/orb-model.js");
const { createWaveTracker } = loadCommonJs("gui/lib/wave.js");
const { createOrbPixels, renderOrb } = loadCommonJs("gui/lib/orb-render.js");

test("voice control resolves visibility and visual state priority", () => {
    assert.equal(resolveControlState({ flags: { input: false } }).visible, false);
    assert.equal(resolveControlState({ flags: { input: true }, inputReady: true }).state, "idle");
    assert.equal(
        resolveControlState({ flags: { input: true }, inputReady: true, recording: true }).state,
        "recording"
    );
    assert.equal(
        resolveControlState({ flags: { input: true }, inputReady: true, working: true }).state,
        "processing"
    );
    assert.equal(
        resolveControlState({ flags: { input: false }, speaking: true }).state,
        "playing"
    );
    assert.equal(
        resolveControlState({
            flags: { conversation: true },
            inputReady: true,
            outputReady: true,
        }).state,
        "armed"
    );
    assert.equal(
        resolveControlState({
            flags: { conversation: true },
            inputReady: true,
            outputReady: true,
            conversationRunning: true,
        }).state,
        "listening"
    );
    assert.equal(
        resolveControlState({
            flags: { conversation: true },
            inputReady: true,
            outputReady: true,
            conversationRunning: true,
            conversationTalking: true,
            conversationSpeakingNow: true,
        }).state,
        "voice"
    );
    assert.equal(
        resolveControlState({
            flags: { conversation: true },
            inputReady: true,
            outputReady: true,
            conversationRunning: true,
            working: true,
            conversationTalking: true,
            conversationSpeakingNow: false,
        }).state,
        "processing"
    );
});

test("the wave keeps recorded bars alive after the user goes silent", () => {
    const tracker = createWaveTracker(32);
    let t = 0;
    for (let i = 0; i < 20; i++) {
        t += 1 / 30;
        tracker.push(t, 0.9);
    }
    const loud = tracker.heights(t);
    assert.equal(loud.length, 32);
    assert.ok(Math.max(...loud) >= 18);
    for (let i = 0; i < 40; i++) {
        t += 1 / 30;
        tracker.push(t, 0);
    }
    const trailing = tracker.heights(t);
    assert.ok(Math.max(...trailing) >= 12, "previous tall bars remain in the history");
    assert.ok(trailing[trailing.length - 1] <= 3, "new silence enters at the right");
    for (let i = 0; i < 120; i++) {
        t += 1 / 30;
        tracker.push(t, 0);
    }
    const cleared = tracker.heights(t);
    assert.ok(cleared[0] <= 6, "old bars eventually roll out on the left");
    assert.ok(Math.max(...cleared) <= 6, "all recorded voice has left the window");
});

test("the GPU orb buffer keeps the exact selected background colour", () => {
    const size = 64;
    const pixels = createOrbPixels(size);
    renderOrb(pixels, size, 1.2, "#405aff");
    assert.equal(pixels.length, size * size * 4);
    const corner = (0 * size + 0) * 4;
    assert.equal(pixels[corner + 3], 0, "corners outside the circle are transparent");
    const inside = (32 * size + 4) * 4;
    assert.equal(pixels[inside + 3], 255, "the circle interior is opaque");
    const center = ((size / 2) * size + size / 2) * 4;
    assert.ok(pixels[center + 1] > 90, "wax light lifts the center channel");
    const other = createOrbPixels(size);
    renderOrb(other, size, 2.4, "#14745c");
    assert.notDeepEqual(Array.from(pixels), Array.from(other));
});

test("conversation orb exposes hover cancellation with an animated cross", () => {
    let cancelled = 0;
    let hovered = null;
    const rt = { I18n: { T: (key) => key } };
    const actions = {
        drag() {},
        primary: () => cancelled++,
        cancel() {},
        stop() {},
    };
    const base = {
        rt,
        info: { state: "listening", visible: true },
        color: "#405aff",
        seconds: 2,
        heights: Array.from({ length: 32 }, () => 2),
        orbSurface: "surface-id",
        actions,
        reducedMotion: false,
        onHover: (event) => (hovered = event.entered),
    };
    const normal = renderControl(rt, { ...base, hovered: false });
    assert.equal(normal.props.fill, "#405aff");
    assert.equal(normal.props.clip, 22);
    const circle = normal.children[0];
    assert.equal(circle.props.key, "hf-orb-circle");
    const surface = circle.children.find((child) => child.props.key === "hf-orb-surface");
    assert.equal(surface.kind, "surface");
    assert.equal(surface.props.image, "surface-id");
    const hit = circle.children.find((child) => child.props.key === "hf-orb-hit");
    assert.ok(hit && hit.props.onHover && hit.props.onPress);
    hit.props.onHover({ entered: true });
    assert.equal(hovered, true);
    hit.props.onPress();
    assert.equal(cancelled, 1);
    assert.equal(circle.children.some((child) => child.props.key === "hf-hover-cancel"), false);

    const hover = renderControl(rt, { ...base, hovered: true });
    const veil = hover.children[0].children.find((child) => child.props.key === "hf-hover-cancel");
    assert.ok(veil);
    assert.equal(veil.props.enter, "fade");
    const cross = veil.children[0];
    assert.equal(cross.kind, "box");
    assert.equal(cross.props.enter, "scale spring:0.25");
    assert.equal(cross.children[0].props.key, undefined);
    assert.equal(cross.children[0].kind, "icon");
});

test("dictation and voice pills lay the wave out across the available width", () => {
    const rt = { I18n: { T: (key) => key } };
    const actions = { drag() {}, primary() {}, cancel() {}, stop() {} };
    const render = (state) =>
        renderControl(rt, {
            info: { state, visible: true },
            color: "#405aff",
            seconds: 1,
            heights: Array.from({ length: 32 }, () => 10),
            hovered: false,
            onHover() {},
            actions,
            reducedMotion: false,
        });
    const voice = render("voice");
    assert.equal(voice.props.w, 226);
    assert.equal(voice.children.some((child) => child.props.key === "hf-main"), false);
    const wave = voice.children.find((child) => child.props.key === "hf-wave");
    assert.equal(wave.props.grow, 1);
    assert.equal(wave.props.justify, "center");
    assert.equal(wave.props.gap, 2);
    assert.equal(wave.children.length, 32);
    assert.ok(wave.children.every((bar) => bar.props.w === 3));
    const recording = render("recording");
    assert.equal(recording.children[0].props.key, "hf-main");
    assert.equal(recording.children[1].props.key, "hf-wave");
    assert.equal(recording.children[2].props.key, "hf-end");
});

test("orb layers use the selected color and native continuous loops", () => {
    const a = orbModel("#405aff");
    const b = orbModel("#14745c");
    assert.equal(a.color, "#405aff");
    assert.equal(b.color, "#14745c");
    assert.equal(a.layers.length, 2);
    assert.ok(a.layers.every((layer) => /^spin:/.test(layer.loop)));
    assert.notEqual(a.layers[0].loop, a.layers[1].loop);
    const blobs = a.layers.flatMap((layer) => layer.blobs);
    assert.equal(blobs.length, 6);
    for (const blob of blobs) {
        assert.match(blob.gradient[0], /^#[0-9a-f]{8}$/);
        assert.equal(blob.gradient[2].slice(7), "00");
        assert.ok(blob.size > 14 && blob.size <= 30);
    }
    assert.notEqual(blobs[0].gradient[0], b.layers[0].blobs[0].gradient[0]);
});
