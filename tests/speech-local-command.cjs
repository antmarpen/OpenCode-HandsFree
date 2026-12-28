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

const { encodeBase64 } = load("gui/lib/base64.js");
const { createSpeech } = load(
    "gui/services/speech.js",
    {},
    { task: { wait: () => Promise.resolve() } }
);

const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function wavBytes(count = 32) {
    const dataLength = count * 2;
    const out = new Uint8Array(44 + dataLength);
    const view = new DataView(out.buffer);
    const put = (offset, text) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    put(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    put(8, "WAVE");
    put(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    put(36, "data");
    view.setUint32(40, dataLength, true);
    for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, (i + 1) * 100, true);
    return out;
}

function base64Bytes(text) {
    return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function createWorld({ command = "C:\\Tools\\local-tts.exe", localSource = "program", args = "" } = {}) {
    const world = {
        spawns: [],
        plays: [],
        toasts: [],
        settings: {
            outputEngine: "local",
            speak: {
                localSource,
                localVoice: "",
                localRate: 1,
                localCommand: command,
                localArgs: args,
            },
        },
    };
    const rt = {
        claim: () => true,
        settings: { get: () => world.settings },
        Console: { Log() {}, Warn() {} },
        I18n: {
            T: (key, params) =>
                params && params.code !== undefined ? `${key}:${params.code}` : key,
        },
        Toast: { Error: (...args) => world.toasts.push(args) },
        refresh() {},
        Audio: {
            PlayBytesAsync: (bytes, mime, options) => {
                const pending = deferred();
                world.plays.push({ bytes, mime, options, ...pending });
                return pending.promise;
            },
            SetVolume() {},
            Stop() {
                for (const play of world.plays) play.resolve(false);
            },
            StopSpeaking() {},
        },
        Process: {
            Spawn: (spec) => {
                const pending = deferred();
                const listeners = [];
                const proc = {
                    spec,
                    killCalls: 0,
                    exited: false,
                    exit: null,
                    emit(stream, bytes) {
                        listeners.forEach((handler) => handler(stream, bytes));
                    },
                    finish(exit) {
                        if (proc.exited) return;
                        proc.exited = true;
                        proc.exit = exit;
                        pending.resolve(exit);
                    },
                };
                const handle = {
                    Id: world.spawns.length + 1,
                    Running: () => !proc.exited,
                    Write: () => true,
                    WriteBytes: () => true,
                    Kill() {
                        proc.killCalls += 1;
                        proc.finish({ code: undefined, timedOut: false, killed: true });
                    },
                    WaitAsync: () => pending.promise,
                    OutputBytes: {
                        Connect: (handler) => {
                            listeners.push(handler);
                            return {
                                Disconnect() {
                                    const index = listeners.indexOf(handler);
                                    if (index >= 0) listeners.splice(index, 1);
                                },
                            };
                        },
                    },
                    Exited: {
                        Connect: () => ({ Disconnect() {} }),
                    },
                };
                proc.handle = handle;
                world.spawns.push(proc);
                return handle;
            },
        },
    };
    const credentials = { resolve: async () => ({ key: "key", baseURL: "" }) };
    return { world, speech: createSpeech(rt, credentials) };
}

const LONG_TEXT = `${"a".repeat(300)}. ${"b".repeat(300)}.`;

test("speaks UTF-8 reply text through the configured local TTS program and validates WAV", async () => {
    const { world, speech } = createWorld();
    const wav = wavBytes();
    const encoded = encodeBase64(wav);
    const job = speech.speak("Xin chào, đây là tiếng Việt!", "reply:vi");
    await flush();

    assert.equal(world.spawns.length, 1);
    const proc = world.spawns[0];
    assert.equal(proc.spec.program, "C:\\Tools\\local-tts.exe");
    assert.equal(Array.isArray(proc.spec.args), true);
    assert.equal(proc.spec.args.length, 0);
    assert.equal(proc.spec.stdin, "Xin chào, đây là tiếng Việt!");
    assert.equal(proc.spec.encoding, "bytes");
    assert.equal(proc.spec.timeout, 120);

    proc.emit("stdout", base64Bytes(encoded.slice(0, 20)));
    proc.emit("stdout", base64Bytes(encoded.slice(20)));
    proc.finish({ code: 0, timedOut: false, killed: false });
    await flush();

    assert.equal(world.plays.length, 1);
    assert.deepEqual(Array.from(world.plays[0].bytes), Array.from(wav));
    assert.equal(world.plays[0].mime, "audio/wav");
    world.plays[0].resolve(true);
    await job;
    assert.deepEqual(world.toasts, []);
    assert.equal(speech.speaking(), false);
});

test("prefetches the next local program chunk while the current WAV plays", async () => {
    const { world, speech } = createWorld();
    const encoded = encodeBase64(wavBytes());
    const job = speech.speak(LONG_TEXT, "reply:prefetch");
    await flush();
    assert.equal(world.spawns.length, 1);

    world.spawns[0].emit("stdout", base64Bytes(encoded));
    world.spawns[0].finish({ code: 0, timedOut: false, killed: false });
    await flush();
    assert.equal(world.spawns.length, 2);
    assert.equal(world.plays.length, 1);

    world.spawns[1].emit("stdout", base64Bytes(encoded));
    world.spawns[1].finish({ code: 0, timedOut: false, killed: false });
    await flush();
    assert.equal(world.plays.length, 1);

    world.plays[0].resolve(true);
    await flush();
    assert.equal(world.plays.length, 2);
    world.plays[1].resolve(true);
    await job;
    assert.equal(world.spawns.length, 2);
    assert.deepEqual(world.toasts, []);
});

test("cancel kills in-flight and prefetched local synthesis without playing late output", async () => {
    const { world, speech } = createWorld();
    const encoded = encodeBase64(wavBytes());
    const job = speech.speak(LONG_TEXT, "reply:cancel");
    await flush();

    world.spawns[0].emit("stdout", base64Bytes(encoded));
    world.spawns[0].finish({ code: 0, timedOut: false, killed: false });
    await flush();
    assert.equal(world.spawns.length, 2);
    assert.equal(world.plays.length, 1);

    speech.cancel();
    assert.equal(world.spawns[1].killCalls, 1);
    await job;
    await flush();
    assert.equal(world.plays.length, 1);
    assert.deepEqual(world.toasts, []);
});

test("rejects malformed base64 and non-WAV output with localized errors", async () => {
    const cases = [
        ["not base64!", "error.localCommandBadAudio"],
        [encodeBase64(new Uint8Array([1, 2, 3])), "error.localCommandBadAudio"],
    ];
    for (const [stdout, key] of cases) {
        const { world, speech } = createWorld();
        const job = speech.speak("Short reply.", "reply:bad");
        await flush();
        world.spawns[0].emit("stdout", base64Bytes(stdout));
        world.spawns[0].finish({ code: 0, timedOut: false, killed: false });
        await job;
        assert.equal(world.plays.length, 0);
        assert.equal(world.toasts.length, 1);
        assert.equal(world.toasts[0][0], "status.speakFailed");
        assert.equal(world.toasts[0][1], key);
    }
});

test("kills a local program that writes beyond the output bound", async () => {
    const { world, speech } = createWorld();
    const job = speech.speak("Short reply.", "reply:loud");
    await flush();
    const proc = world.spawns[0];
    proc.emit("stdout", new Uint8Array(12 * 1024 * 1024));
    assert.ok(proc.killCalls >= 1);
    await job;
    assert.equal(world.plays.length, 0);
    assert.deepEqual(world.toasts, [["status.speakFailed", "error.localCommandTooLarge"]]);
});

test("reports timeout and exit failures without exposing wrapper stderr", async () => {
    {
        const { world, speech } = createWorld();
        const job = speech.speak("Short reply.", "reply:timeout");
        await flush();
        world.spawns[0].finish({ code: undefined, timedOut: true, killed: false });
        await job;
        assert.deepEqual(world.toasts, [["status.speakFailed", "error.timedOut"]]);
    }
    {
        const { world, speech } = createWorld();
        const job = speech.speak("Short reply.", "reply:exit");
        await flush();
        world.spawns[0].emit("stderr", base64Bytes("SECRET_TOKEN"));
        world.spawns[0].finish({ code: 7, timedOut: false, killed: false });
        await job;
        assert.equal(world.toasts.length, 1);
        assert.equal(world.toasts[0][0], "status.speakFailed");
        assert.match(world.toasts[0][1], /error\.localCommandFailed/);
        assert.match(world.toasts[0][1], /7/);
        assert.doesNotMatch(world.toasts[0][1], /SECRET_TOKEN/);
    }
});

test("keeps the system voice path when the system source is selected", async () => {
    const { world, speech } = createWorld({ command: "", localSource: "system" });
    void speech;
    const spoken = [];
    world.settings.speak.localCommand = "";
    const original = world.settings;
    const rt = {
        claim: () => true,
        settings: { get: () => original },
        I18n: { T: (key) => key },
        Toast: { Error: (...args) => world.toasts.push(args) },
        refresh() {},
        Audio: {
            SpeakAsync: async (text, options) => {
                spoken.push({ text, options });
                return true;
            },
        },
    };
    const speechService = createSpeech(rt, { resolve: async () => ({ key: "key", baseURL: "" }) });
    await speechService.speak("Hola.", "reply:system");
    assert.equal(world.spawns.length, 0);
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].text, "Hola.");
    assert.equal(speech.speaking(), false);
});

test("requires a configured program when the external program source is selected", async () => {
    const { world, speech } = createWorld({ command: "" });
    await speech.speak("Short reply.", "reply:missing");
    assert.equal(world.spawns.length, 0);
    assert.equal(world.plays.length, 0);
    assert.deepEqual(world.toasts, [["status.speakFailed", "error.localCommandMissing"]]);
});

test("passes parsed local program arguments and rejects invalid quoting", async () => {
    {
        const { world, speech } = createWorld({
            args: '--script "C:\\Tools\\my wrapper.py" --voice "Mai Anh"',
        });
        const job = speech.speak("Short reply.", "reply:args");
        await flush();
        assert.equal(world.spawns.length, 1);
        const args = world.spawns[0].spec.args;
        assert.equal(args.length, 4);
        assert.equal(args[0], "--script");
        assert.equal(args[1], "C:\\Tools\\my wrapper.py");
        assert.equal(args[2], "--voice");
        assert.equal(args[3], "Mai Anh");
        world.spawns[0].emit("stdout", base64Bytes(encodeBase64(wavBytes())));
        world.spawns[0].finish({ code: 0, timedOut: false, killed: false });
        await flush();
        world.plays[0].resolve(true);
        await job;
        assert.deepEqual(world.toasts, []);
    }
    {
        const { world, speech } = createWorld({ args: '--script "unclosed' });
        await speech.speak("Short reply.", "reply:bad-args");
        assert.equal(world.spawns.length, 0);
        assert.deepEqual(world.toasts, [["status.speakFailed", "error.localArgsInvalid"]]);
    }
});
