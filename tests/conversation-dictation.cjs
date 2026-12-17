const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCommonJs(file, dependencies = {}) {
    const module = { exports: {} };
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    vm.runInNewContext(source, {
        module,
        require: (name) => dependencies[name] || loadCommonJs(path.join(path.dirname(file), name + ".js")),
        console,
    });
    return module.exports;
}

function wav(seconds = 0.5) {
    const bytes = new Uint8Array(44 + 32000 * seconds);
    const view = new DataView(bytes.buffer);
    const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVE");
    text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data");
    view.setUint32(40, bytes.length - 44, true);
    for (let offset = 44; offset < bytes.length; offset += 2) view.setInt16(offset, 1000, true);
    return bytes;
}

test("incomplete stored pauses fall back to 1200 ms and valid settings survive", () => {
    const { createSettings } = loadCommonJs("gui/lib/settings.js");
    let silenceMs = 1;
    const settings = createSettings({
        Value: () => ({ Get: () => ({ conversation: { silenceMs } }) }),
    });
    assert.equal(settings.get().conversation.silenceMs, 1200);
    for (silenceMs of [400, 1350, 5000]) {
        assert.equal(settings.get().conversation.silenceMs, silenceMs);
    }
});

test("turn keeps 600 ms before speech and 700 ms after the final loud sample", () => {
    const { trimTurn } = loadCommonJs("gui/lib/turn-audio.js");
    const { inspect } = loadCommonJs("gui/lib/wav.js");
    const audio = trimTurn(wav(4), 5000, { startAt: 6000, endAt: 7000 });
    assert.equal(inspect(audio).duration, 2.3);
    assert.equal(inspect(audio).peak, 1000 / 32768);
});

test("second turn starts and closes while first transcribes; cancel drops pending delivery", async () => {
    const captureQueue = [];
    const deferred = [];
    const delivered = [];
    const connection = () => ({ Connect: () => ({ Disconnect() {} }) });
    const settings = { inputEngine: "cloud", transcribe: { inputDevice: "", localBinary: "", localModel: "" } };
    const rt = {
        Sessions: { Routed: () => ({ id: "session", serverId: "local" }) },
        voice: { Get: () => ({ conversation: true }) },
        settings: { get: () => settings },
        Audio: { StartCaptureAsync: async () => {
            const capture = { Level: connection(), Recording: () => true, Cancel() {}, StopAsync: async () => wav() };
            captureQueue.push(capture);
            return capture;
        } },
        System: { Now: () => 1000 },
        refresh() {},
        Toast: { Info() {}, Error() {}, Show: () => ({ Dismiss() {} }) },
        I18n: { T: (key) => key },
        Layout: { OpenSettings() {} },
        Console: { Warn() {} },
        Disposing: connection(),
    };
    rt.voice.Changed = connection();
    const { createDictation } = loadCommonJs("gui/services/dictation.js");
    const dictation = createDictation(rt, {
        interrupt() {},
        transcribe: () => new Promise((resolve) => deferred.push(resolve)),
        deliver: async (...args) => delivered.push(args),
    });
    assert.equal(await dictation.listen(), true);
    let reopening;
    await dictation.stopTurn(null, () => {
        assert.equal(deferred.length, 0, "capture released before transcription starts");
        reopening = dictation.listen();
    });
    assert.equal(deferred.length, 1);
    assert.equal(await reopening, true, "new capture starts while transcription is pending");
    assert.equal(await dictation.stopTurn(), undefined);
    await Promise.resolve();
    assert.equal(captureQueue.length, 2, "second capture closed independently");
    dictation.cancel();
    deferred[0]({ text: "obsolete first turn" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(delivered.length, 0, "cancel prevents stale transcription delivery");
});

test("cancelling while Desktop releases the device discards the resulting WAV", async () => {
    const { createDictation } = loadCommonJs("gui/services/dictation.js");
    const signal = { Connect: () => ({ Disconnect() {} }) };
    let release;
    let calls = 0;
    const dictation = createDictation({
        Sessions: { Routed: () => ({ id: "chat" }) },
        voice: { Changed: signal, Get: () => ({ conversation: true }) },
        settings: { get: () => ({
            inputEngine: "cloud", transcribe: { inputDevice: "", localBinary: "", localModel: "" },
        }) },
        Audio: { StartCaptureAsync: async () => ({
            Level: signal,
            StopAsync: () => new Promise((resolve) => { release = resolve; }),
        }) },
        System: { Now: () => 1000 },
        Disposing: signal,
        refresh() {},
    }, { transcribe: async () => { calls++; } });
    await dictation.listen();
    const stopping = dictation.stopTurn();
    dictation.cancel();
    release(wav());
    await stopping;
    assert.equal(calls, 0);
    assert.equal(dictation.active(), false);
});
