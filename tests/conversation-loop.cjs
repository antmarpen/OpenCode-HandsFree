"use strict";

// Dynamic integration check for the conversation loop (gui/services/conversation.js) driving
// the real dictation service (gui/services/dictation.js) over a mocked host: synthetic WAV
// audio, delayed transcription promises, and a manually advanced timer instead of setInterval.
// Level calibration: rmsToLevel(0.5) is 1 (voiced), rmsToLevel(0.0001) is 0 (quiet); the
// smoother keeps a turn voiced for ~6 extra ticks after the level drops.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

/** Tick callbacks captured from conversation.js's setInterval call. */
const tickFns = [];

function load(file, dependencies = {}, globals = {}) {
    const module = { exports: {} };
    const resolved = path.resolve(__dirname, "..", file);
    const source = fs.readFileSync(
        fs.existsSync(resolved) || file.endsWith(".js") ? resolved : `${resolved}.js`,
        "utf8"
    );
    vm.runInNewContext(source, {
        module,
        require: (name) => dependencies[name] || load(path.resolve(path.dirname(file), name)),
        console,
        setTimeout,
        clearTimeout,
        ...globals,
    });
    return module.exports;
}

const { createDictation } = load("gui/services/dictation.js");
const { createConversation } = load(
    "gui/services/conversation.js",
    {},
    {
        setInterval(fn) {
            tickFns.push(fn);
            return tickFns.length;
        },
        clearInterval() {},
    }
);
const { createVoiceStatus } = load("gui/lib/status.js");
const { inspect } = load("gui/lib/wav.js");

/** Resolves every microtask chained so far, including the services' async starts. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** 16 kHz mono 16-bit WAV: silent prefix, then a constant loud tone. */
function synthWav({ seconds = 3, silentSeconds = 0.8, amplitude = 1000 } = {}) {
    const frames = Math.round(seconds * 16000);
    const silentFrames = Math.round(silentSeconds * 16000);
    const dataBytes = frames * 2;
    const bytes = new Uint8Array(44 + dataBytes);
    const view = new DataView(bytes.buffer);
    const text = (offset, value) =>
        [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    text(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    text(8, "WAVE");
    text(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, "data");
    view.setUint32(40, dataBytes, true);
    for (let frame = 0; frame < frames; frame++) {
        view.setInt16(44 + frame * 2, frame < silentFrames ? 0 : amplitude, true);
    }
    return bytes;
}

function createWorld(options = {}) {
    const wavOptions = options.wav || {};
    const world = {
        now: 1000,
        composerText: "",
        speaking: false,
        ducked: false,
        speechCancels: 0,
        toasts: [],
        delivered: [],
        transcribeCalls: [],
        transcribeDeferreds: [],
        captures: [],
        stopSpeakingCalls: [],
        voiceStore: new Map(),
        settings: {
            inputEngine: "cloud",
            outputEngine: "cloud",
            defaultInput: false,
            defaultOutput: false,
            transcribe: {
                inputDevice: "",
                localBinary: "",
                localModel: "",
                cloudModel: "whisper",
                provider: "prov",
                cloudURL: "",
            },
            speak: { cloudModel: "tts", provider: "prov", cloudURL: "", localEnabled: false },
            conversation: { silenceMs: 1000, default: true, suspendOnBlur: false },
        },
    };

    const signal = () => {
        const subs = new Set();
        return {
            Connect(fn) {
                subs.add(fn);
                return { Disconnect() { subs.delete(fn); } };
            },
            emit(value) {
                for (const fn of [...subs]) fn(value);
            },
        };
    };

    function makeCapture() {
        const cap = {
            alive: true,
            cancelled: false,
            stopped: false,
            levelSignal: signal(),
            Level: null,
            Recording() {
                return cap.alive;
            },
            Cancel() {
                cap.cancelled = true;
                cap.alive = false;
            },
            async StopAsync() {
                cap.stopped = true;
                return synthWav(wavOptions);
            },
        };
        cap.Level = { Connect: (fn) => cap.levelSignal.Connect(fn) };
        return cap;
    }

    const rt = {
        Sessions: { Routed: () => ({ id: "session-a", serverId: "srv" }) },
        voice: {
            Get: (id) => world.voiceStore.get(id),
            Set: (id, value) => world.voiceStore.set(id, value),
            Changed: signal(),
        },
        settings: { get: () => world.settings },
        System: { Now: () => world.now },
        Composer: { Text: () => world.composerText },
        Audio: {
            StartCaptureAsync: async () => {
                if (options.failFirst > 0) {
                    options.failFirst -= 1;
                    throw new Error("mic busy");
                }
                const cap = makeCapture();
                world.captures.push(cap);
                return cap;
            },
        },
        Toast: {
            Info: (...args) => world.toasts.push(["info", ...args]),
            Error: (...args) => world.toasts.push(["error", ...args]),
            Show: (payload) => {
                world.toasts.push(["show", payload]);
                return { Dismiss() {} };
            },
        },
        I18n: { T: (key) => key },
        Layout: { OpenSettings() {} },
        Console: { Warn() {}, Log() {} },
        refresh() {},
        FocusChanged: signal(),
        Disposing: signal(),
        stopTick: { Get: () => 0, Set() {}, Changed: signal() },
    };

    const status = createVoiceStatus(rt, { configured: () => true });

    const transcribe = async (audio) => {
        world.transcribeCalls.push(audio);
        return new Promise((resolve) => world.transcribeDeferreds.push(resolve));
    };
    const deliver = options.deliver || (async (...args) => {
        world.delivered.push(args);
    });
    const speech = {
        speaking: () => world.speaking,
        duck: () => { world.ducked = true; },
        restore: () => { world.ducked = false; },
        cancel() {
            world.ducked = false;
            world.speaking = false;
            world.speechCancels += 1;
        },
    };
    const stopSpeaking = () => {
        speech.cancel();
        world.stopSpeakingCalls.push(1);
    };

    const dictation = createDictation(rt, { interrupt() {}, transcribe, deliver });
    const conversation = createConversation(rt, { dictation, speech, status, stopSpeaking, handoff: options.handoff });
    const tickFn = tickFns[tickFns.length - 1];

    world.rt = rt;
    world.dictation = dictation;
    world.conversation = conversation;
    world.currentCapture = () => world.captures[world.captures.length - 1];

    /** Advances the fake clock by `ms` per driver tick, like the real 40 ms interval would. */
    world.tick = async (count = 1, { ms = 40 } = {}) => {
        for (let i = 0; i < count; i++) {
            world.now += ms;
            tickFn();
            await flush();
        }
    };
    world.tickVoiced = async (count = 1) => {
        for (let i = 0; i < count; i++) {
            world.currentCapture().levelSignal.emit(0.5);
            await world.tick();
        }
    };
    world.tickQuiet = async (count = 1) => {
        for (let i = 0; i < count; i++) {
            world.currentCapture().levelSignal.emit(0.0001);
            await world.tick();
        }
    };
    world.resolveTranscription = async (index, result) => {
        world.transcribeDeferreds[index](result);
        await flush();
    };
    return world;
}

test("a slow first send waits for the created session and subsequent turns reuse it", async () => {
    const { createDraftHandoff } = load("gui/lib/draft-handoff");
    const { createDelivery } = load("gui/services/delivery");
    const handoff = createDraftHandoff();
    const world = createWorld({ handoff, deliver: (...args) => deliver(...args) });
    const { rt, conversation, dictation } = world;
    const deliver = createDelivery(rt, { handoff });
    const requests = [];
    let created;
    let session;
    rt.currentRoute = () => session ? { kind: "session" } : { kind: "draft", directory: "/work", server: "sidecar" };
    rt.Sessions.Routed = () => session;
    rt.Server = {
        EncodeUri: encodeURIComponent,
        async RequestAsync(method, path) {
            requests.push(path);
            if (path === "/api/session") return new Promise((resolve) => { created = resolve; });
            return { ok: true };
        },
    };
    const tabs = [{ id: "original", kind: "draft", active: true, server: "local", directory: "/work" }];
    const listeners = new Set();
    let openRequested;
    rt.Composer.IsEmpty = () => true;
    rt.Tabs = {
        List: () => tabs.map((tab) => ({ ...tab })),
        Changed: {
            Connect(fn) {
                listeners.add(fn);
                return { Disconnect: () => listeners.delete(fn) };
            },
        },
        Open({ sessionId }) {
            openRequested = sessionId;
            return "tab";
        },
        Close(id) {
            const index = tabs.findIndex((tab) => tab.id === id);
            if (index >= 0) tabs.splice(index, 1);
        },
    };
    async function speak(index) {
        await world.tickVoiced(20);
        for (let i = 0; i < 48 && !world.transcribeCalls[index]; i++) await world.tickQuiet();
        await world.resolveTranscription(index, { text: `turn ${index}` });
    }
    conversation.start();
    await world.tick();
    await speak(0);
    await world.tick(10);
    assert.equal(dictation.working(), true);
    assert.equal(world.captures.length, 1, "do not record another turn for the draft");
    created({ ok: true, json: { data: { id: "created" } } });
    await flush();
    assert.equal(openRequested, "created");
    assert.deepEqual(tabs.map((tab) => tab.id), ["original"], "keep draft until Desktop opens the session");
    session = { id: openRequested, serverId: "local", directory: "/work" };
    tabs[0].active = false;
    tabs.push({ id: "tab", kind: "session", sessionId: session.id, active: true, server: "local", directory: "/work" });
    for (const notify of [...listeners]) notify();
    await world.tick(2);
    assert.deepEqual(tabs.map((tab) => tab.id), ["tab"]);
    assert.equal(listeners.size, 0);
    assert.equal(dictation.recording(), true);
    await speak(1);
    assert.deepEqual(requests, ["/api/session", "/api/session/created/prompt", "/api/session/created/prompt"]);
});

test("conversation loop: turn is trimmed, transcribed with delay, delivered, and listening restarts", async () => {
    const world = createWorld();
    const { conversation, dictation } = world;

    conversation.start();
    assert.equal(conversation.running(), true);
    assert.equal(conversation.phase(), "listening");

    await world.tick();
    assert.equal(dictation.recording(), true, "capture starts on its own");
    assert.equal(world.captures.length, 1);

    // ~1 s of silence, then 160 ms of voice, then quiet until the turn closes
    // (the smoother keeps the turn voiced ~6 ticks after the level drops).
    await world.tickQuiet(25);
    await world.tickVoiced(4);
    for (let i = 0; i < 48 && world.transcribeCalls.length === 0; i++) await world.tickQuiet();

    assert.equal(world.transcribeCalls.length, 1, "transcription started");
    assert.equal(conversation.phase(), "transcribing", "the closing turn shows as transcribing");
    assert.equal(dictation.working(), true);
    assert.equal(world.captures.length, 2, "listening restarts while transcribing");
    assert.equal(dictation.recording(), true);

    // Voice spans 2120..2240 on a capture opened at 1040: pre-roll 600 ms, trail 700 ms,
    // and the level smoother keeps the turn voiced ~240 ms past the last loud tick.
    const trimmed = inspect(world.transcribeCalls[0]);
    assert.ok(
        trimmed.duration > 1.4 && trimmed.duration < 2.6,
        `trimmed turn keeps voice plus pre-roll and trail (${trimmed.duration}s)`
    );
    assert.ok(Math.abs(trimmed.peak - 1000 / 32768) < 1e-6, "trimmed audio keeps the voice peak");

    await world.resolveTranscription(0, { text: "hello" });
    assert.equal(world.delivered.length, 1);
    assert.equal(world.delivered[0][0].id, "session-a");
    assert.equal(world.delivered[0][0].serverId, "srv");
    assert.equal(world.delivered[0][1], "hello");
    assert.equal(world.delivered[0][2].send, true);
    assert.equal(dictation.working(), false);

    // A second full turn on the restarted capture.
    await world.tickVoiced(4);
    for (let i = 0; i < 48 && world.transcribeCalls.length < 2; i++) await world.tickQuiet();
    assert.equal(world.transcribeCalls.length, 2);
    await world.resolveTranscription(1, { text: "again" });
    assert.equal(world.delivered.length, 2);
    assert.equal(world.delivered[1][1], "again");
    assert.equal(world.delivered[1][2].send, true);

    conversation.stop();
    assert.equal(conversation.running(), false);
    assert.equal(conversation.phase(), "idle");
    assert.equal(dictation.recording(), false);
    assert.ok(world.currentCapture().cancelled, "stop cancels the live capture");
});

test("runningFor follows the live target before the navigation tick and explicit start switches owner", async () => {
    const world = createWorld();
    const { conversation, dictation, rt } = world;
    let session = { id: "session-a", serverId: "srv" };
    rt.Sessions.Routed = () => session;
    conversation.start();
    await world.tick();
    assert.equal(conversation.runningFor({ id: "session-a", serverId: "srv" }), true);
    assert.equal(conversation.runningFor({ id: "session-b", serverId: "srv" }), false);

    // The target changes synchronously, before the 40 ms driver has cancelled capture.
    session = { id: "session-b", serverId: "srv" };
    assert.equal(conversation.running(), true, "global command state remains active until tick");
    assert.equal(conversation.runningFor(session), false, "UI state is target-scoped immediately");

    // An immediate click must not be swallowed by the previous owner's running flag.
    conversation.start();
    await flush();
    assert.equal(dictation.recording(), true, "new target starts capture without waiting for tick");
    assert.ok(world.captures[0].cancelled, "unrelated live capture is cancelled first");
    assert.equal(conversation.runningFor(session), true);
});

test("a new draft never inherits listening; returning to the original chat resumes it", async () => {
    const world = createWorld();
    const { conversation, dictation, rt } = world;
    let draftId = null;
    rt.currentDraftId = () => draftId;
    rt.currentRoute = () => draftId
        ? { kind: "draft", directory: "/work", server: "sidecar" }
        : { kind: "session" };
    conversation.start();
    await world.tick();
    draftId = "first";
    assert.equal(conversation.runningFor(), false);
    await world.tick();
    assert.equal(world.captures[0].cancelled, true);
    assert.equal(dictation.recording(), false);
    conversation.start();
    await world.tick();
    assert.equal(conversation.runningFor(), true);
    draftId = "second";
    assert.equal(conversation.runningFor(), false, "same folder, different draft");
    await world.tick();
    assert.equal(world.captures[1].cancelled, true);
    assert.equal(dictation.recording(), false);
    draftId = null;
    await world.tick();
    assert.equal(conversation.runningFor(), true);
    assert.equal(world.captures.length, 3);
    draftId = "third";
    await world.tick();
    assert.equal(dictation.recording(), false);
});

test("navigation tick cancels a live capture from an unrelated target", async () => {
    const world = createWorld();
    const { conversation, dictation, rt } = world;
    let session = { id: "session-a", serverId: "srv" };
    rt.Sessions.Routed = () => session;
    conversation.start();
    await world.tick();
    session = { id: "session-b", serverId: "srv" };
    assert.equal(conversation.runningFor(session), false);
    await world.tick();
    assert.equal(dictation.recording(), false);
    assert.ok(world.captures[0].cancelled);
});

test("barge-in: sustained voice while the reply speaks stops playback and the next turn delivers", async () => {
    const world = createWorld();
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    assert.equal(dictation.recording(), true);

    world.speaking = true;
    await world.tickVoiced(3);
    assert.equal(conversation.phase(), "speaking");
    assert.equal(world.ducked, true);
    assert.equal(world.stopSpeakingCalls.length, 1, "no barge-in before the threshold");

    // 12 more voiced ticks: accumulated voiced time passes the 600 ms barge threshold.
    await world.tickVoiced(12);
    assert.equal(world.stopSpeakingCalls.length, 2, "barge-in stopped playback once");
    assert.equal(world.speaking, false);
    assert.equal(world.delivered.length, 0);

    // The same capture survives: the user's own voice is a turn, not echo.
    await world.tickVoiced(2);
    for (let i = 0; i < 48 && world.transcribeCalls.length === 0; i++) await world.tickQuiet();
    assert.equal(world.transcribeCalls.length, 1, "post-barge turn is transcribed");
    await world.resolveTranscription(0, { text: "stop" });
    assert.equal(world.delivered.length, 1);
    assert.equal(world.delivered[0][2].send, true);
});

test("composer text blocks the turn: capture is discarded without transcription", async () => {
    const world = createWorld();
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    world.composerText = "user is typing";

    await world.tickVoiced(2);
    for (let i = 0; i < 48 && !world.toasts.some((entry) => entry.includes("status.conversationBlocked")); i++) {
        await world.tickQuiet();
    }

    assert.ok(
        world.toasts.some((entry) => entry.includes("status.conversationBlocked")),
        "blocked turn announces itself"
    );
    assert.equal(world.transcribeCalls.length, 0);
    assert.equal(world.delivered.length, 0);
    assert.ok(world.captures[0].cancelled, "blocked capture is discarded");

    world.composerText = "";
    await world.tick();
    assert.equal(world.captures.length, 2, "the loop recovers and listens again");
    assert.equal(dictation.recording(), true);
});

test("turning the conversation switch off stops capture and the loop", async () => {
    const world = createWorld();
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    assert.equal(dictation.recording(), true);

    world.voiceStore.set("session-a", { conversation: false });
    await world.tick();

    assert.equal(conversation.running(), false);
    assert.equal(conversation.phase(), "idle");
    assert.ok(world.currentCapture().cancelled, "live capture is cancelled");
    assert.equal(world.stopSpeakingCalls.length, 2, "start and halt each stop speech once");
});

test("capped capture: voiced audio is enqueued, silent capture is discarded", async () => {
    // The capped turn is trimmed to the first moments of the capture, so this WAV
    // starts speaking after only 100 ms of silence.
    const voiced = createWorld({ wav: { silentSeconds: 0.1 } });
    voiced.conversation.start();
    await voiced.tick();
    await voiced.tickVoiced(2);
    voiced.currentCapture().alive = false;
    await voiced.tick();
    assert.equal(voiced.transcribeCalls.length, 1, "capped capture with voice is transcribed");
    const capped = inspect(voiced.transcribeCalls[0]);
    assert.ok(capped.duration >= 0.4, `capped turn kept enough audio (${capped.duration}s)`);
    assert.ok(Math.abs(capped.peak - 1000 / 32768) < 1e-6);
    voiced.conversation.stop();

    const silent = createWorld();
    silent.conversation.start();
    await silent.tick();
    await silent.tickQuiet(2);
    silent.currentCapture().alive = false;
    await silent.tick();
    assert.equal(silent.transcribeCalls.length, 0, "silent capped capture is discarded");
    await silent.tick();
    assert.equal(silent.captures.length, 2, "listening restarts after the discard");
});

test("failed capture start backs off before retrying", async () => {
    const world = createWorld({ failFirst: 1 });
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    assert.equal(world.captures.length, 0);
    assert.ok(world.toasts.some((entry) => entry.includes("status.micDenied")));
    assert.equal(dictation.recording(), false);

    await world.tick(10);
    assert.equal(world.captures.length, 0, "no retry inside the 3 s backoff window");

    await world.tick(1, { ms: 3200 });
    assert.equal(world.captures.length, 1, "listening retries after the backoff window");
    assert.equal(dictation.recording(), true);
});

test("window blur suspends the loop and focus resumes it", async () => {
    const world = createWorld();
    world.settings.conversation.suspendOnBlur = true;
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    assert.equal(dictation.recording(), true);

    world.rt.FocusChanged.emit(false);
    assert.equal(conversation.phase(), "suspended");
    assert.ok(world.currentCapture().cancelled, "blur cancels the live capture");
    assert.equal(dictation.recording(), false);

    await world.tick(3);
    assert.equal(world.captures.length, 1, "no capture while suspended");

    world.rt.FocusChanged.emit(true);
    await world.tick();
    assert.equal(world.captures.length, 2, "focus resumes listening");
    assert.equal(conversation.phase(), "listening");
    assert.equal(dictation.recording(), true);
});

test("disposing cancels capture and speech", async () => {
    const world = createWorld();
    const { conversation, dictation } = world;

    conversation.start();
    await world.tick();
    world.speaking = true;

    world.rt.Disposing.emit();
    assert.equal(dictation.recording(), false);
    assert.equal(
        world.speechCancels,
        2,
        "dispose cancels speech: once from start, once from the dispose handler"
    );
});
