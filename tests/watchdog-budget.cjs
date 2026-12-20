const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCommonJs(file, dependencies = {}, globals = {}) {
    const module = { exports: {} };
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    vm.runInNewContext(source, {
        module,
        require: (name) =>
            dependencies[name] ||
            loadCommonJs(path.join(path.dirname(file), name.endsWith(".js") ? name : `${name}.js`), {}, globals),
        console,
        setTimeout,
        clearTimeout,
        Promise,
        ...globals,
    });
    return module.exports;
}

/** 16 kHz mono 16-bit WAV; `amplitude` 0 is silence. */
function wav(seconds, amplitude = 1000) {
    const dataBytes = Math.round(seconds * 16000) * 2;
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
    for (let offset = 44; offset < bytes.length; offset += 2) {
        view.setInt16(offset, amplitude, true);
    }
    return bytes;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("chunked peak scanning matches a full WAV inspection", () => {
    const { inspect, scanPeak } = loadCommonJs("gui/lib/wav.js");
    const bytes = wav(1, 0);
    new DataView(bytes.buffer).setInt16(44 + 20000, 16000, true);
    const info = inspect(bytes, false);
    const full = inspect(bytes).peak;
    let chunked = 0;
    for (let offset = 0; offset < info.dataLength; offset += 7000) {
        chunked = Math.max(
            chunked,
            scanPeak(bytes, info, offset, Math.min(info.dataLength, offset + 7000))
        );
    }
    assert.equal(full, 16000 / 32768);
    assert.equal(chunked, full);
});

test("long conversation turns yield while scanning and still reach transcription", async () => {
    const task = { wait: () => (yields++, Promise.resolve()) };
    let yields = 0;
    const { createDictation } = loadCommonJs("gui/services/dictation.js", {}, { task });
    const signal = () => ({ Connect: () => ({ Disconnect() {} }) });
    const transcribed = [];
    const delivered = [];
    const rt = {
        Sessions: { Routed: () => ({ id: "chat", serverId: "local" }) },
        voice: { Get: () => ({ conversation: true }), Changed: signal() },
        settings: {
            get: () => ({
                inputEngine: "cloud",
                transcribe: { inputDevice: "", localBinary: "", localModel: "" },
            }),
        },
        Audio: {
            StartCaptureAsync: async () => ({
                Level: { Connect: () => ({ Disconnect() {} }) },
                Recording() {
                    return true;
                },
                Cancel() {},
                StopAsync: async () => wav(6),
            }),
        },
        System: { Now: () => 1000 },
        refresh() {},
        Toast: { Info() {}, Error() {}, Show: () => ({ Dismiss() {} }) },
        I18n: { T: (key) => key },
        Layout: { OpenSettings() {} },
        Console: { Warn() {} },
        Disposing: signal(),
    };
    const dictation = createDictation(rt, {
        interrupt() {},
        transcribe: async (audio) => {
            transcribed.push(audio);
            return { text: "largo" };
        },
        deliver: async (...args) => delivered.push(args),
    });
    assert.equal(await dictation.listen(), true);
    await dictation.stopTurn();
    for (let i = 0; i < 6 && transcribed.length === 0; i++) await flush();
    assert.ok(yields > 0, "the peak scan yielded to the host");
    assert.equal(transcribed.length, 1);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0][1], "largo");
});

test("a silent long turn is still dropped after a chunked scan", async () => {
    let yields = 0;
    const task = { wait: () => (yields++, Promise.resolve()) };
    const { createDictation } = loadCommonJs("gui/services/dictation.js", {}, { task });
    const signal = () => ({ Connect: () => ({ Disconnect() {} }) });
    const transcribed = [];
    const rt = {
        Sessions: { Routed: () => ({ id: "chat", serverId: "local" }) },
        voice: { Get: () => ({ conversation: true }), Changed: signal() },
        settings: {
            get: () => ({
                inputEngine: "cloud",
                transcribe: { inputDevice: "", localBinary: "", localModel: "" },
            }),
        },
        Audio: {
            StartCaptureAsync: async () => ({
                Level: { Connect: () => ({ Disconnect() {} }) },
                Recording() {
                    return true;
                },
                Cancel() {},
                StopAsync: async () => wav(6, 0),
            }),
        },
        System: { Now: () => 1000 },
        refresh() {},
        Toast: { Info() {}, Error() {}, Show: () => ({ Dismiss() {} }) },
        I18n: { T: (key) => key },
        Layout: { OpenSettings() {} },
        Console: { Warn() {} },
        Disposing: signal(),
    };
    const dictation = createDictation(rt, {
        interrupt() {},
        transcribe: async (audio) => {
            transcribed.push(audio);
            return { text: "no" };
        },
        deliver: async () => {},
    });
    assert.equal(await dictation.listen(), true);
    await dictation.stopTurn();
    for (let i = 0; i < 6; i++) await flush();
    assert.ok(yields > 0);
    assert.equal(transcribed.length, 0, "silence never reaches the provider");
});

test("chunked base64 ranges join into the same encoding as the whole buffer", () => {
    const { encodeBase64 } = loadCommonJs("gui/lib/base64.js");
    const bytes = new Uint8Array(1000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37) & 255;
    const parts = [];
    for (let from = 0; from < bytes.length; from += 96) {
        parts.push(encodeBase64(bytes, from, Math.min(bytes.length, from + 96)));
    }
    assert.equal(parts.join(""), encodeBase64(bytes));
});

test("local transcription encodes long audio for stdin across host yields", async () => {
    let yields = 0;
    const task = { wait: () => (yields++, Promise.resolve()) };
    const { transcribeLocal } = loadCommonJs("gui/services/transcribe-local.js", {}, { task });
    const { encodeBase64 } = loadCommonJs("gui/lib/base64.js");
    const audio = new Uint8Array(120000);
    for (let i = 0; i < audio.length; i++) audio[i] = i & 255;
    let stdin = "";
    const rt = {
        I18n: { T: (key) => key },
        System: { RandomId: () => "00000000-0000-0000-0000-000000000000" },
        App: { TempDir: () => "C:/temp", Platform: "windows" },
        Process: {
            RunAsync: async (spec) => {
                stdin = spec.stdin;
                return { ok: true, stdout: "texto local" };
            },
        },
    };
    const text = await transcribeLocal(rt, audio, {
        binary: "whisper-cli",
        model: "model.bin",
        language: "auto",
    });
    assert.equal(text, "texto local");
    assert.ok(yields > 0, "base64 encoding yielded between chunks");
    assert.equal(stdin, encodeBase64(audio));
});
