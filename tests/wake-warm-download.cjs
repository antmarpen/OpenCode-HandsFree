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
const { matchWakePhrase } = load("gui/lib/wake-word.js");
const { WHISPER_MODELS, modelById, modelURL } = load("gui/lib/model-catalog.js");
const { transcribeLocalServer } = load("gui/services/transcribe-local.js");
const { downloadModel, windowsDownloadScript, posixDownloadScript } = load("gui/services/model-download.js");

test("wake phrase matches ignoring case, punctuation and diacritics", () => {
    assert.equal(matchWakePhrase("Hey, OpenCode! Fix the tests", "hey opencode").command, "fix the tests");
    assert.equal(matchWakePhrase("hey opencode", "hey opencode").command, "");
    assert.equal(matchWakePhrase("fix the tests", "hey opencode"), null);
    assert.equal(matchWakePhrase("Này OpenCode sửa lỗi", "nay opencode").command, "sua loi");
});

test("model catalog has pinned sizes and full sha256 digests", () => {
    for (const m of WHISPER_MODELS) {
        assert.match(m.sha256, /^[0-9a-f]{64}$/);
        assert.ok(m.bytes > 1000000);
        assert.ok(modelURL(m).endsWith(m.file));
    }
    assert.equal(modelById("nope").id, "base");
});

test("warm server transcription posts multipart to /inference", async () => {
    let seen;
    const rt = {
        System: { RandomId: () => "abc-def" },
        I18n: { T: (k) => k },
        Http: { FetchAsync: async (req) => { seen = req; return { ok: true, json: { text: " xin chào " } }; } },
    };
    const text = await transcribeLocalServer(rt, new Uint8Array([1, 2, 3]), { url: "http://127.0.0.1:8080", language: "vi" });
    assert.equal(text, "xin chào");
    assert.equal(seen.url, "http://127.0.0.1:8080/inference");
    assert.equal(seen.method, "POST");
});

test("download verifies size and sha256 before moving into place", async () => {
    assert.match(windowsDownloadScript(), /Get-FileHash/);
    assert.match(posixDownloadScript(), /sha256/);
    let spec;
    const rt = {
        App: { Platform: "linux" },
        I18n: { T: (k) => k },
        Process: { RunAsync: async (s) => { spec = s; return { ok: true }; } },
    };
    const model = await downloadModel(rt, "base", "/tmp/models/ggml-base.bin");
    assert.equal(model.id, "base");
    assert.equal(spec.env.HF_SHA256, model.sha256);
    assert.equal(spec.env.HF_BYTES, String(model.bytes));
    await assert.rejects(() => downloadModel(rt, "base", "  "), /needPath/);
});

const { speechParts, FAST_RATE_MULTIPLIER } = load("gui/services/speech.js");
test("fast mode starts with a very short first chunk", () => {
    const text = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ");
    const normal = speechParts(text, false);
    const fast = speechParts(text, true);
    assert.ok(fast[0].length <= 60, `fast first chunk ${fast[0].length}`);
    assert.ok(fast[0].length < normal[0].length);
    assert.equal(FAST_RATE_MULTIPLIER, 1.35);
    assert.equal(fast.join(" ").replace(/\s+/g, " "), text);
});

const { matchVoiceCommand } = load("gui/lib/voice-commands.js");
test("voice commands match in English, Vietnamese and Spanish", () => {
    assert.equal(matchVoiceCommand("Stop!"), "stop");
    assert.equal(matchVoiceCommand("dừng lại"), "stop");
    assert.equal(matchVoiceCommand("đọc lại"), "repeat");
    assert.equal(matchVoiceCommand("repeat"), "repeat");
    assert.equal(matchVoiceCommand("nói chậm thôi"), "slower");
    assert.equal(matchVoiceCommand("nói nhanh hơn"), "faster");
    assert.equal(matchVoiceCommand("más despacio"), "slower");
    assert.equal(matchVoiceCommand("stop the server and restart it"), null);
    assert.equal(matchVoiceCommand(""), null);
});

test("companion wake listener config and script are wired", () => {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../companion/wake-listener.config.json"), "utf8"));
    assert.equal(config.phrase, "hey opencode");
    assert.ok(config.confidence > 0 && config.confidence < 1);
    const script = fs.readFileSync(path.resolve(__dirname, "../companion/wake-listener.ps1"), "utf8");
    assert.match(script, /System\.Speech/);
    assert.match(script, /-Install/);
    assert.match(script, /Start-Process/);
});

test("companion supports desktop and CLI targets, Rust crate present", () => {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../companion/wake-listener.config.json"), "utf8"));
    assert.equal(config.target, "desktop");
    assert.equal(config.cliCommand, "opencode");
    const main = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/main.rs"), "utf8");
    assert.match(main, /Target::Cli/);
    assert.match(main, /Target::Desktop/);
    const phrase = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/phrase.rs"), "utf8");
    assert.match(phrase, /matches_vietnamese_diacritics/);
});

test("companion web target opens configurable local web UI", () => {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../companion/wake-listener.config.json"), "utf8"));
    assert.equal(config.webURL, "http://127.0.0.1:28894");
    const script = fs.readFileSync(path.resolve(__dirname, "../companion/wake-listener.ps1"), "utf8");
    assert.match(script, /target -eq "web"/);
    assert.match(script, /127\.0\.0\.1:28894/);
    const main = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/main.rs"), "utf8");
    assert.match(main, /Target::Web/);
    const cfg = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/config.rs"), "utf8");
    assert.match(cfg, /DEFAULT_WEB_URL: &str = "http:\/\/127\.0\.0\.1:28894"/);
    assert.match(cfg, /parses_web_target_and_url/);
});

test("rust companion provides native hot-path utilities with unit tests", () => {
    const sha = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/sha256.rs"), "utf8");
    assert.match(sha, /verify_model/);
    assert.match(sha, /ba7816bf/); // SHA-256("abc") test vector
    const audio = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/audio.rs"), "utf8");
    assert.match(audio, /wav_peak/);
    assert.match(audio, /base64_encode/);
    const main = fs.readFileSync(path.resolve(__dirname, "../companion/rust/src/main.rs"), "utf8");
    for (const cmd of ["verify-model", "wav-peak", "base64"]) assert.match(main, new RegExp(cmd));
});
