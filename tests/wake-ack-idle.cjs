"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function load(file, deps = {}) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), {
        module, console, setTimeout, clearTimeout, Promise, Uint8Array, setInterval, clearInterval,
        require: (name) => deps[name] || load(path.join(path.dirname(file), name.endsWith(".js") ? name : `${name}.js`)),
    });
    return module.exports;
}
const { isWakeAckEcho } = load("gui/lib/wake-word.js");
const { isIdleExpired } = load("gui/lib/conversation-idle.js");

test("wake acknowledgement echo is recognized in en/vi/es and dropped", () => {
    assert.equal(isWakeAckEcho("Mm-hmm, listening"), true);
    assert.equal(isWakeAckEcho("Ừm, đang nghe"), true);
    assert.equal(isWakeAckEcho("Ajá, te escucho"), true);
    assert.equal(isWakeAckEcho("listening to the tests fail"), false);
    assert.equal(isWakeAckEcho("fix the tests"), false);
    assert.equal(isWakeAckEcho(""), false);
});

test("idle timeout expires only after the configured silent minutes", () => {
    assert.equal(isIdleExpired(1000 + 5 * 60000, 1000, 5), true);
    assert.equal(isIdleExpired(1000 + 5 * 60000 - 1, 1000, 5), false);
    assert.equal(isIdleExpired(1000 + 999 * 60000, 1000, 0), false);
    assert.equal(isIdleExpired(1000, 0, 5), false);
});

test("settings default wakeAck on and idle timeout 5, invalid values fall back", () => {
    const { createSettings, validIdleTimeout } = load("gui/lib/settings.js");
    let stored = {};
    const settings = createSettings({ Value: () => ({ Get: () => stored }) });
    assert.equal(settings.get().conversation.wakeAck, true);
    assert.equal(settings.get().conversation.idleTimeoutMinutes, 5);
    stored = { conversation: { idleTimeoutMinutes: 999 } };
    assert.equal(settings.get().conversation.idleTimeoutMinutes, 5);
    stored = { conversation: { idleTimeoutMinutes: 0, wakeAck: false } };
    assert.equal(settings.get().conversation.idleTimeoutMinutes, 0);
    assert.equal(settings.get().conversation.wakeAck, false);
    assert.equal(validIdleTimeout(120), true);
    assert.equal(validIdleTimeout(121), false);
});

function wav() {
    const bytes = new Uint8Array(44 + 16000);
    const view = new DataView(bytes.buffer);
    const text = (o, v) => [...v].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVE");
    text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data");
    view.setUint32(40, bytes.length - 44, true);
    for (let o = 44; o < bytes.length; o += 2) view.setInt16(o, 1000, true);
    return bytes;
}

test("wake phrase alone speaks acknowledgement; its echo is not delivered", async () => {
    const connection = () => ({ Connect: () => ({ Disconnect() {} }) });
    const settings = {
        inputEngine: "cloud",
        transcribe: { inputDevice: "", localBinary: "", localModel: "", localServerURL: "" },
        conversation: { wakeWord: true, wakePhrase: "hey opencode", wakeAck: true, voiceCommands: true },
    };
    const rt = {
        Sessions: { Routed: () => ({ id: "s", serverId: "local" }) },
        voice: { Get: () => ({ conversation: true }), Changed: connection() },
        settings: { get: () => settings },
        Audio: { StartCaptureAsync: async () => ({ Level: connection(), Recording: () => true, Cancel() {}, StopAsync: async () => wav() }) },
        System: { Now: () => 100000 },
        refresh() {}, Layout: { OpenSettings() {} }, Console: { Warn() {} },
        Toast: { Info() {}, Error() {}, Show: () => ({ Dismiss() {} }) },
        I18n: { T: (k) => (k === "status.wakeAck" ? "Mm-hmm, listening" : k) },
        Disposing: connection(),
    };
    const acks = []; const delivered = [];
    const transcripts = ["hey opencode", "Mm-hmm, listening"];
    const { createDictation } = load("gui/services/dictation.js");
    const dictation = createDictation(rt, {
        interrupt() {},
        transcribe: async () => ({ text: transcripts.shift() }),
        deliver: async (...a) => delivered.push(a),
        speech: { acknowledge: async (t) => { acks.push(t); return true; }, repeatLast: () => false, adjustRate: () => 1 },
        stopSpeaking() {},
    });
    await dictation.listen(); await dictation.stopTurn();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(acks, ["Mm-hmm, listening"]);
    assert.equal(delivered.length, 0);
    await dictation.listen(); await dictation.stopTurn();
    await new Promise((r) => setImmediate(r));
    assert.equal(delivered.length, 0, "ack echo dropped, not sent to agent");
});

test("acknowledge uses TTS path without becoming the repeatable last reply", async () => {
    const spoken = [];
    const rt = {
        settings: { get: () => ({ outputEngine: "local", speak: { localEnabled: true, localCommand: "", localRate: 1, localVoice: "", fastMode: false } }) },
        Audio: { SpeakAsync: async (t) => { spoken.push(t); return true; }, Stop() {}, StopSpeaking() {} },
        System: { Now: () => 1, RandomId: () => "x" },
        claim: () => true, refresh() {},
        Toast: { Error() {} }, Console: { Log() {} }, I18n: { T: (k) => k },
    };
    const { createSpeech } = load("gui/services/speech.js");
    const speech = createSpeech(rt, {});
    assert.equal(await speech.acknowledge("Mm-hmm, listening"), true);
    assert.deepEqual(spoken, ["Mm-hmm, listening."]);
    assert.equal(speech.repeatLast(), false);
    assert.equal(speech.caption(), "");
});
