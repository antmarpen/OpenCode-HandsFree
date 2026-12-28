const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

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

const { createSpeech } = load(
    "gui/services/speech.js",
    {},
    { task: { wait: () => Promise.resolve() } }
);

const flush = () => new Promise((resolve) => setImmediate(resolve));

function createWorld() {
    const world = { runs: [], plays: [], toasts: [] };
    const rt = {
        claim: () => true,
        settings: {
            get: () => ({
                outputEngine: "local",
                speak: { localEnabled: true, localCommand: "vieneu-speak", localVoice: "", localRate: 1 },
            }),
        },
        Console: { Log() {}, Warn() {} },
        I18n: { T: (key) => key },
        Toast: { Error: (...args) => world.toasts.push(args) },
        refresh() {},
        Process: {
            RunAsync: async (spec) => {
                world.runs.push(spec);
                // "AQID" is base64 for bytes [1, 2, 3].
                return { ok: true, stdout: "AQID", stderr: "", code: 0 };
            },
        },
        Audio: {
            PlayBytesAsync: async (bytes, mime) => {
                world.plays.push({ bytes: Array.from(bytes), mime });
                return true;
            },
            SetVolume() {},
            Stop() {},
            StopSpeaking() {},
            SpeakAsync: async () => {
                throw new Error("OS voice must not run when a local command is set");
            },
        },
    };
    return { world, speech: createSpeech(rt, { resolve: async () => ({}) }) };
}

test("local TTS command receives text on stdin and its base64 WAV is played", async () => {
    const { world, speech } = createWorld();
    await speech.speak("Xin chào bạn.", "reply:local-command");
    await flush();
    assert.equal(world.runs.length, 1);
    assert.equal(world.runs[0].program, "vieneu-speak");
    assert.equal(world.runs[0].stdin, "Xin chào bạn.");
    assert.deepEqual(world.plays, [{ bytes: [1, 2, 3], mime: "audio/wav" }]);
    assert.deepEqual(world.toasts, []);
});
