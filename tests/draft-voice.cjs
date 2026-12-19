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
        setTimeout,
        clearTimeout,
    });
    return module.exports;
}

function wav(seconds = 0.5) {
    const bytes = new Uint8Array(44 + Math.floor(32000 * seconds));
    const view = new DataView(bytes.buffer);
    const text = (offset, value) =>
        [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    text(0, "RIFF");
    view.setUint32(4, bytes.length - 8, true);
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
    view.setUint32(40, bytes.length - 44, true);
    for (let offset = 44; offset < bytes.length; offset += 2) view.setInt16(offset, 1000, true);
    return bytes;
}

function makeDraftWorld(options = {}) {
    const settings = {
        inputEngine: "cloud",
        defaultInput: false,
        defaultOutput: false,
        autoSend: false,
        conversation: { default: false, suspendOnBlur: true, silenceMs: 1200 },
        transcribe: { inputDevice: "", localBinary: "", localModel: "", cloudURL: "", cloudModel: "", provider: "" },
        speak: {},
        ...options.settings,
    };
    if (options.settings && options.settings.conversation) {
        settings.conversation = {
            default: false,
            suspendOnBlur: true,
            silenceMs: 1200,
            ...options.settings.conversation,
        };
    }
    let routed = null;
    let route = { kind: "draft", server: "sidecar", directory: "C:\\work" };
    const inserted = [];
    let focused = 0;
    const copied = [];
    const runs = [];
    const openedTabs = [];
    const closedTabs = [];
    let tabs = [{ id: "draft_1", kind: "draft", active: true }];
    const tabChanged = { Connect: (fn) => {
        tabChanged.fn = fn;
        return { Disconnect() { delete tabChanged.fn; } };
    } };
    const requests = [];
    const toasts = [];
    const captured = [];
    const delivered = [];
    const connection = () => ({ Connect: () => ({ Disconnect() {} }) });
    const rt = {
        Sessions: {
            Routed: () => routed,
            Get: () => routed,
            RoutedChanged: connection(),
        },
        App: {
            Route: () => route,
            RouteChanged: connection(),
            PluginDataDir: () => "plugin-data",
        },
        Composer: {
            Active: () => true,
            Directory: () => route.directory || "",
            InsertText: (text) => inserted.push(text),
            Focus: () => focused++,
            Text: () => "",
            IsEmpty: () => true,
        },
        Commands: {
            Run: (id) => {
                runs.push(id);
                return options.submitResult !== false;
            },
        },
        Tabs: {
            List: () => tabs,
            Changed: tabChanged,
            Close: (id) => closedTabs.push(id),
            Open: (spec) => {
                if (options.openTabResult === false) return null;
                openedTabs.push(spec);
                return "session_1";
            },
        },
        Server: {
            EncodeUri: (value) => encodeURIComponent(value),
            RequestAsync: async (method, path, body, requestOptions) => {
                requests.push({ method, path, body, server: requestOptions?.server });
                if (options.requestFails === path) {
                    return { ok: false, status: 500, text: "nope", error: "nope" };
                }
                if (path === "/api/session") {
                    return { ok: true, status: 200, json: { data: { id: "ses_created" } }, text: "" };
                }
                return { ok: true, status: 200, json: { data: {} }, text: "" };
            },
        },
        System: {
            Now: () => 1000,
            CopyText: (text) => copied.push(text),
        },
        Toast: {
            Info: (...args) => toasts.push(args),
            Error: (...args) => toasts.push(args),
            Show: () => ({ Dismiss() {} }),
        },
        I18n: { T: (key) => key },
        Layout: { OpenSettings() {} },
        Console: { Warn() {} },
        settings: { get: () => settings, version: () => 1 },
        voice: {
            Get: () => (options.storedVoice || {}),
            Changed: connection(),
            Version: () => 1,
        },
        Audio: {
            StartCaptureAsync: async (spec) => {
                const capture = {
                    spec,
                    Level: connection(),
                    Recording: () => true,
                    Cancel() {},
                    StopAsync: async () => wav(),
                };
                captured.push(capture);
                return capture;
            },
        },
        Disposing: connection(),
        refresh() {},
    };
    return {
        rt,
        settings,
        inserted,
        get focused() { return focused; },
        copied,
        runs,
        openedTabs,
        requests,
        toasts,
        captured,
        delivered,
        closedTabs,
        setTabs: (next) => (tabs = next),
        setRouted: (session) => (routed = session),
        setRoute: (next) => (route = next),
    };
}

test("draft targets resolve from the draft route and read settings defaults only", () => {
    const { resolveTarget, sameTarget, draftTarget, targetKey } = loadCommonJs("gui/lib/target.js");
    const { readFlags } = loadCommonJs("gui/lib/flags.js");
    const world = makeDraftWorld({ settings: { defaultInput: true, defaultOutput: false } });
    let voiceReads = 0;
    world.rt.voice.Get = () => {
        voiceReads++;
        return { input: false };
    };

    const target = resolveTarget(world.rt);
    assert.equal(target.draft, true);
    assert.equal(target.serverId, "sidecar");
    assert.equal(target.directory, "C:\\work");
    assert.equal(targetKey(target), "draft:sidecar:draft_1:C:\\work");
    assert.deepEqual({ ...readFlags(world.rt, target) }, {
        conversation: false,
        input: true,
        output: false,
    });
    assert.equal(voiceReads, 0, "draft flags never read per-session overrides");
    assert.equal(sameTarget(target, draftTarget(world.rt.App.Route(), target.directory, "draft_1")), true);
    assert.equal(sameTarget(target, draftTarget(world.rt.App.Route(), target.directory, "draft_2")), false);

    world.settings.conversation.default = true;
    world.settings.defaultInput = false;
    world.settings.defaultOutput = false;
    assert.deepEqual({ ...readFlags(world.rt, target) }, {
        conversation: true,
        input: true,
        output: true,
    });

    world.setRoute({ kind: "session", server: "sidecar", sessionId: "ses_1", directory: "C:\\work" });
    assert.equal(resolveTarget(world.rt), null, "draft route is gone once a session is routed");
});

test("successful draft auto-send closes only the original draft after deferred session activation", async () => {
    const { createDelivery } = loadCommonJs("gui/services/delivery.js");
    const world = makeDraftWorld({ settings: { autoSend: true } });
    const deliver = createDelivery(world.rt);
    const target = loadCommonJs("gui/lib/target.js").resolveTarget(world.rt);
    await deliver(target, "sent", { send: true });
    assert.deepEqual(world.closedTabs, []);
    world.setTabs([
        { id: "draft_1", kind: "draft", active: false },
        { id: "session_1", kind: "session", sessionId: "ses_created", active: true },
    ]);
    world.rt.Tabs.Changed.fn();
    assert.deepEqual(world.closedTabs, ["draft_1"]);
    assert.equal(world.rt.Tabs.Changed.fn, undefined);
});

test("draft cleanup preserves edits, other drafts in the same folder and unrelated navigation", async () => {
    const { createDelivery } = loadCommonJs("gui/services/delivery.js");
    const { resolveTarget } = loadCommonJs("gui/lib/target.js");
    for (const scenario of ["edited", "switched", "unrelated", "edited while opening", "close failed"]) {
        const world = makeDraftWorld();
        const target = resolveTarget(world.rt);
        const other = { id: "draft_2", kind: "draft", active: true };
        if (scenario === "edited") world.rt.Composer.IsEmpty = () => false;
        if (scenario === "switched") world.setTabs([other]);
        await createDelivery(world.rt)(target, "sent", { send: true });
        if (scenario === "switched") {
            assert.deepEqual(world.copied, ["sent"]);
            assert.equal(world.requests.length, 0);
        } else if (scenario === "edited while opening") {
            world.rt.Composer.IsEmpty = () => false;
            world.rt.Tabs.Changed.fn();
        } else if (scenario === "unrelated" || scenario === "close failed") {
            const session = { id: "session_1", kind: "session", sessionId: "ses_created", active: true };
            world.setTabs([{ id: "draft_1", kind: "draft", active: false }, scenario === "unrelated" ? other : session]);
            world.rt.Tabs.Close = () => {
                world.closedTabs.push("attempt");
                throw new Error("close failed");
            };
            world.rt.Tabs.Changed.fn();
        }
        assert.deepEqual(world.closedTabs, scenario === "close failed" ? ["attempt"] : [], scenario);
        assert.equal(world.rt.Tabs.Changed.fn, undefined, scenario);
    }
});

test("review follows the same focus and navigation rules for drafts and sessions", async () => {
    const { createDelivery } = loadCommonJs("gui/services/delivery.js");
    const { resolveTarget } = loadCommonJs("gui/lib/target.js");
    for (const draft of [true, false]) {
        const world = makeDraftWorld({ settings: { autoSend: false } });
        if (!draft) {
            world.setRoute({ kind: "session" });
            world.setRouted({ id: "original", serverId: "remote" });
        }
        const target = resolveTarget(world.rt);
        const deliver = createDelivery(world.rt);
        await deliver(target, "review");
        world.setRoute({ kind: "session" });
        world.setRouted({ id: "another", serverId: "local" });
        await deliver(target, "moved");
        assert.deepEqual(world.inserted, ["review"]);
        assert.equal(world.focused, 1);
        assert.deepEqual(world.copied, ["moved"]);
        assert.equal(world.requests.length, 0);
        if (!draft) {
            await deliver(target, "send", { send: true });
            assert.equal(world.requests[0].path, "/api/session/original/prompt");
            assert.equal(world.requests[0].server, "remote");
        }
    }
});

test("delivery on a draft inserts in review mode and submits in auto-send mode", async () => {
    const { createDelivery } = loadCommonJs("gui/services/delivery.js");
    const { createDraftHandoff } = loadCommonJs("gui/lib/draft-handoff.js");
    const { resolveTarget } = loadCommonJs("gui/lib/target.js");

    const review = makeDraftWorld();
    const reviewHandoff = createDraftHandoff();
    const deliverReview = createDelivery(review.rt, { handoff: reviewHandoff });
    const target = resolveTarget(review.rt);
    await deliverReview(target, "hello draft", { send: false });
    assert.deepEqual(review.inserted, ["hello draft"]);
    assert.equal(review.runs.length, 0);

    const auto = makeDraftWorld({ settings: { autoSend: true } });
    auto.rt.Composer.Agent = () => "build";
    auto.rt.Composer.Model = () => ({ providerId: "nan", modelId: "qwen", variant: "high" });
    const autoHandoff = createDraftHandoff();
    const deliverAuto = createDelivery(auto.rt, { handoff: autoHandoff });
    const autoTarget = resolveTarget(auto.rt);
    await deliverAuto(autoTarget, "auto draft", { send: false });
    assert.deepEqual(auto.inserted, []);
    assert.deepEqual(auto.runs, []);
    assert.deepEqual(auto.requests.map((request) => request.path), [
        "/api/session",
        "/api/session/ses_created/prompt",
    ]);
    const plain = (value) => JSON.parse(JSON.stringify(value));
    assert.deepEqual(plain(auto.requests[0].body), {
        location: { directory: "C:\\work" },
        agent: "build",
        model: { id: "qwen", providerID: "nan", variant: "high" },
    });
    assert.deepEqual(plain(auto.requests[1].body), { text: "auto draft" });
    assert.deepEqual(plain(auto.openedTabs), [
        { sessionId: "ses_created", directory: "C:\\work", focus: true },
    ]);
    assert.equal(autoHandoff.pending("ses_created"), true);
    auto.setTabs([]);
    auto.rt.Tabs.Changed.fn();
    assert.equal(autoHandoff.take("ses_wrong"), false, "a different created session cannot claim the handoff");
    assert.equal(autoHandoff.pending("ses_created"), true);

    const failed = makeDraftWorld({
        settings: { autoSend: true },
        requestFails: "/api/session/ses_created/prompt",
    });
    const failedHandoff = createDraftHandoff();
    const deliverFailed = createDelivery(failed.rt, { handoff: failedHandoff });
    await assert.rejects(
        () => deliverFailed(resolveTarget(failed.rt), "nope", { send: false }),
        /nope/
    );
    assert.equal(failedHandoff.pending(), false, "failed submit clears the pending handoff");

    const noTab = makeDraftWorld({ settings: { autoSend: true }, openTabResult: false });
    const noTabHandoff = createDraftHandoff();
    const deliverNoTab = createDelivery(noTab.rt, { handoff: noTabHandoff });
    await assert.rejects(
        () => deliverNoTab(resolveTarget(noTab.rt), "no tab", { send: false }),
        /could not open the new session/
    );
    assert.equal(noTabHandoff.pending(), false);

    const moved = makeDraftWorld({ settings: { autoSend: true } });
    const movedTarget = resolveTarget(moved.rt);
    moved.setRouted({ id: "ses_other", serverId: "sidecar", directory: "C:\\work" });
    moved.setRoute({ kind: "session", server: "sidecar", sessionId: "ses_other", directory: "C:\\work" });
    const deliverMoved = createDelivery(moved.rt, { handoff: createDraftHandoff() });
    await deliverMoved(movedTarget, "copy me", { send: false });
    assert.deepEqual(moved.inserted, []);
    assert.deepEqual(moved.copied, ["copy me"]);
});

test("dictation starts on a draft using settings defaults and delivers to the draft", async () => {
    const { createDictation } = loadCommonJs("gui/services/dictation.js");
    const world = makeDraftWorld({ settings: { defaultInput: true } });
    const dictation = createDictation(world.rt, {
        interrupt() {},
        transcribe: async () => ({ text: "draft transcript" }),
        deliver: async (...args) => world.delivered.push(args),
    });
    assert.equal(await dictation.listen(), true);
    assert.equal(world.captured.length, 1);
    await dictation.stopTurn();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(world.delivered.length, 1);
    assert.equal(world.delivered[0][0].draft, true);
    assert.equal(world.delivered[0][1], "draft transcript");
    dictation.cancel();

    world.settings.defaultInput = false;
    world.settings.conversation.default = false;
    world.settings.conversation = { ...world.settings.conversation, default: false };
    assert.equal(await dictation.listen(), false, "dictation stays off when the default is off");
});
