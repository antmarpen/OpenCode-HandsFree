"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function load(file, deps = {}) {
    const module = { exports: {} };
    const resolved = path.resolve(__dirname, "..", file);
    vm.runInNewContext(fs.readFileSync(resolved, "utf8"), {
        module, console, setTimeout, clearTimeout, Promise, Uint8Array,
        require: (name) => deps[name] || load(path.join(path.dirname(file), name.endsWith(".js") ? name : `${name}.js`)),
    });
    return module.exports;
}
const { createNoiseFloor, validNoiseStrength } = load("gui/lib/noise-floor.js");
const { parseVocabulary, vocabularyPrompt, applyReplacements } = load("gui/lib/vocabulary.js");
const { transcribeLocal, transcribeLocalServer, windowsScript, posixScript } =
    load("gui/services/transcribe-local.js");
const { transcribeCloud } = load("gui/services/transcribe-cloud.js");

test("noise floor gates steady room noise above the base threshold", () => {
    const noise = createNoiseFloor(0.22);
    // Café murmur at 0.30 would cross the fixed 0.22 threshold.
    const threshold = noise.sample(0.3, { playing: false, strength: 2 });
    assert.ok(threshold > 0.3, `threshold ${threshold} should gate 0.30 noise`);
    for (let i = 0; i < 100; i++) noise.sample(0.3, { playing: false, strength: 2 });
    assert.ok(noise.threshold(2) > 0.3);
    // Speech clearly above the room still counts.
    assert.ok(0.55 >= noise.threshold(2));
});

test("noise floor falls fast in a quiet room and ignores playback", () => {
    const noise = createNoiseFloor(0.22);
    noise.sample(0.4, { playing: false, strength: 2 });
    for (let i = 0; i < 50; i++) noise.sample(0.02, { playing: false, strength: 2 });
    assert.equal(noise.threshold(2), 0.22);
    const floor = noise.floor();
    for (let i = 0; i < 50; i++) noise.sample(0.9, { playing: true, strength: 2 });
    assert.equal(noise.floor(), floor);
});

test("noise strength validation and threshold cap", () => {
    assert.equal(validNoiseStrength(1), true);
    assert.equal(validNoiseStrength(5), true);
    assert.equal(validNoiseStrength(0), false);
    assert.equal(validNoiseStrength(6), false);
    assert.equal(validNoiseStrength(2.5), false);
    const noise = createNoiseFloor(0.22);
    noise.sample(0.95, { playing: false, strength: 5 });
    assert.ok(noise.threshold(5) <= 0.6);
    noise.reset();
    assert.equal(noise.threshold(2), 0.22);
});

test("vocabulary parses words and replacement pairs", () => {
    const parsed = parseVocabulary("OpenCode, VieNeu-TTS\nopen code => OpenCode\nopencode");
    assert.equal(parsed.words.join("|"), "OpenCode|VieNeu-TTS");
    assert.equal(parsed.replacements.map((r) => r.join("=>")).join("|"), "open code=>OpenCode");
    assert.equal(vocabularyPrompt("OpenCode, VieNeu-TTS\nopen code => OpenCode"), "OpenCode, VieNeu-TTS");
    assert.equal(vocabularyPrompt(""), "");
    assert.ok(vocabularyPrompt(Array(200).fill("word").join(",")).length <= 800);
});

test("replacements fix transcripts whole-phrase and case-insensitively", () => {
    const vocab = "open code => OpenCode\nvieneu => VieNeu-TTS";
    assert.equal(
        applyReplacements("Open Code, dùng vieneu nhé", vocab),
        "OpenCode, dùng VieNeu-TTS nhé"
    );
    // Not inside a larger word.
    assert.equal(applyReplacements("opencodex vieneux", vocab), "opencodex vieneux");
    assert.equal(applyReplacements("không đổi", ""), "không đổi");
});

test("local whisper scripts pass the vocabulary prompt only when set", async () => {
    assert.match(windowsScript(), /--prompt/);
    assert.match(windowsScript(), /HF_PROMPT/);
    assert.match(posixScript(), /--prompt "\$HF_PROMPT"/);
    let spec;
    const rt = {
        App: { Platform: "linux", TempDir: () => "/tmp" },
        System: { RandomId: () => "abc-def" },
        I18n: { T: (k) => k },
        Process: { RunAsync: async (s) => { spec = s; return { ok: true, stdout: "hi" }; } },
    };
    await transcribeLocal(rt, new Uint8Array([1, 2, 3]), {
        binary: "whisper-cli", model: "m.bin", language: "vi", prompt: "OpenCode, VieNeu-TTS",
    });
    assert.equal(spec.env.HF_PROMPT, "OpenCode, VieNeu-TTS");
});

test("server and cloud transcription send the prompt field", async () => {
    const bodies = [];
    const rt = {
        System: { RandomId: () => "abc-def" },
        I18n: { T: (k) => k },
        Http: {
            FetchAsync: async (req) => {
                bodies.push(Buffer.from(req.bytes).toString("utf8"));
                return { ok: true, json: { text: "hi" } };
            },
        },
    };
    await transcribeLocalServer(rt, new Uint8Array([1]), {
        url: "http://127.0.0.1:8080", language: "vi", prompt: "OpenCode",
    });
    await transcribeCloud(rt, new Uint8Array([1]), {
        url: "https://api.openai.com/v1", model: "whisper-1", language: "vi", prompt: "OpenCode",
    }, "key");
    assert.equal(bodies.length, 2);
    for (const body of bodies) {
        assert.match(body, /name="prompt"\r\n\r\nOpenCode/);
    }
});

test("noise floor survives non-finite and out-of-range levels", () => {
    const noise = createNoiseFloor(0.22);
    assert.equal(noise.sample(NaN, { playing: false, strength: 2 }), 0.22);
    assert.equal(noise.sample(Infinity, { playing: false, strength: 2 }), 0.22);
    noise.sample(0.3, { playing: false, strength: 2 });
    const before = noise.threshold(2);
    assert.equal(noise.sample(NaN, { playing: false, strength: 2 }), before);
    noise.sample(-5, { playing: false, strength: 2 });
    assert.ok(noise.floor() >= 0);
    noise.sample(99, { playing: false, strength: 2 });
    assert.ok(noise.threshold(2) <= 0.6);
    // Invalid strength falls back instead of breaking the threshold.
    assert.ok(Number.isFinite(noise.sample(0.3, { playing: false, strength: "x" })));
});

test("vocabulary edge cases: duplicates, self-reference, punctuation bounds", () => {
    assert.equal(vocabularyPrompt("OpenCode, opencode, OPENCODE"), "OpenCode");
    assert.equal(vocabularyPrompt(`${"x".repeat(900)}, OpenCode`), "OpenCode");
    assert.equal(applyReplacements("code code", "code => code code"), "code code code code");
    assert.equal(applyReplacements("nói—vieneu—nhé", "vieneu => VieNeu-TTS"), "nói—VieNeu-TTS—nhé");
    assert.equal(applyReplacements("tiếng vieneu", "vieneu => VieNeu"), "tiếng VieNeu");
    assert.equal(parseVocabulary("=> x, y =>, , ;").words.length, 0);
    assert.equal(applyReplacements("", "a => b"), "");
    assert.equal(applyReplacements(null, "a => b"), "");
});
