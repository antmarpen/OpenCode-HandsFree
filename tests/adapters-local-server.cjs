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
const { createVoiceStatus } = load("gui/lib/status.js");
const { outputAdapterFor, localOutputAdapters } = load("gui/lib/adapters.js");
const { createSettings } = load("gui/lib/settings.js");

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

function createWorld(overrides = {}) {
    const world = {
        requests: [],
        plays: [],
        toasts: [],
        logs: [],
        settings: {
            outputEngine: "local",
            speak: {
                localSource: "server",
                localServerURL: "http://127.0.0.1:8000/v1",
                localServerModel: "local-model",
                localServerVoice: "voice-a",
                localServerFormat: "wav",
                localServerSpeed: 1.2,
                ...overrides,
            },
        },
    };
    const rt = {
        claim: () => true,
        settings: { get: () => world.settings },
        Console: { Log: (line) => world.logs.push(line), Warn() {} },
        I18n: { T: (key) => key },
        Toast: { Error: (...args) => world.toasts.push(args) },
        refresh() {},
        Http: {
            FetchAsync: (request) => {
                const pending = deferred();
                world.requests.push({ request, ...pending });
                return pending.promise;
            },
        },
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
    };
    const speech = createSpeech(rt, { resolve: async () => ({ key: "key", baseURL: "" }) });
    return { world, speech };
}

test("local OpenAI-compatible server speaks through the shared clip player without auth", async () => {
    const { world, speech } = createWorld();
    const bytes = wavBytes();
    const job = speech.speak("Hola.", "reply:local-server");
    await flush();
    assert.equal(world.requests.length, 1);
    const request = world.requests[0].request;
    assert.equal(request.url, "http://127.0.0.1:8000/v1/audio/speech");
    assert.equal(request.method, "POST");
    assert.equal("Authorization" in request.headers, false);
    assert.equal(request.headers["Content-Type"], "application/json");
    const body = JSON.parse(request.body);
    assert.equal(body.input, "Hola.");
    assert.equal(body.model, "local-model");
    assert.equal(body.voice, "voice-a");
    assert.equal(body.response_format, "wav");
    assert.equal(body.speed, 1.2);
    assert.match(world.logs[0], /local server url=http:\/\/127\.0\.0\.1:8000\/v1/);

    world.requests[0].resolve({
        ok: true,
        status: 200,
        bytes,
        headers: { "content-type": "audio/wav" },
    });
    await flush();
    assert.equal(world.plays.length, 1);
    assert.equal(world.plays[0].mime, "audio/wav");
    assert.equal(world.plays[0].bytes.byteLength, bytes.byteLength);
    world.plays[0].resolve(true);
    await job;
    assert.deepEqual(world.toasts, []);
    assert.equal(speech.speaking(), false);
});

test("local server adapter fixes streaming WAV sizes and rejects invalid audio", async () => {
    {
        const { world, speech } = createWorld();
        const bytes = wavBytes();
        const view = new DataView(bytes.buffer);
        view.setUint32(4, 0xffffffff, true);
        view.setUint32(40, 0xffffffff, true);
        const job = speech.speak("Hola.", "reply:stream-wav");
        await flush();
        world.requests[0].resolve({
            ok: true,
            status: 200,
            bytes,
            headers: { "content-type": "audio/wav" },
        });
        await flush();
        assert.equal(world.plays.length, 1);
        const played = world.plays[0].bytes;
        const playedView = new DataView(played.buffer, played.byteOffset, played.byteLength);
        assert.equal(playedView.getUint32(4, true), played.byteLength - 8);
        assert.equal(playedView.getUint32(40, true), played.byteLength - 44);
        world.plays[0].resolve(true);
        await job;
        assert.deepEqual(world.toasts, []);
    }
    {
        const { world, speech } = createWorld();
        const job = speech.speak("Hola.", "reply:bad-audio");
        await flush();
        world.requests[0].resolve({
            ok: true,
            status: 200,
            bytes: new Uint8Array([1, 2, 3]),
            headers: { "content-type": "audio/wav" },
        });
        await job;
        assert.equal(world.plays.length, 0);
        assert.deepEqual(world.toasts, [
            ["status.speakFailed", "error.localServerBadAudio"],
        ]);
    }
});

test("local server adapter rejects non-loopback URLs and missing configuration", async () => {
    {
        const { world, speech } = createWorld({ localServerURL: "https://api.example/v1" });
        await speech.speak("Hola.", "reply:remote");
        assert.equal(world.requests.length, 0);
        assert.deepEqual(world.toasts, [
            ["status.speakFailed", "error.localServerURLNotLocal"],
        ]);
    }
    {
        const { world, speech } = createWorld({ localServerURL: "" });
        await speech.speak("Hola.", "reply:missing-url");
        assert.deepEqual(world.toasts, [
            ["status.speakFailed", "error.localServerURLMissing"],
        ]);
    }
    {
        const { world, speech } = createWorld({ localServerModel: "" });
        await speech.speak("Hola.", "reply:missing-model");
        assert.deepEqual(world.toasts, [
            ["status.speakFailed", "error.localServerModelMissing"],
        ]);
    }
});

test("adapter catalog exposes local output sources and capabilities", () => {
    const settings = createSettings({
        Value: () => ({ Get: () => ({}), Set() {}, Version: () => 1 }),
    }).defaults;
    assert.equal(
        localOutputAdapters()
            .map((adapter) => adapter.localSource)
            .join(","),
        "system,program,server"
    );
    assert.equal(outputAdapterFor({ ...settings, outputEngine: "local" }).id, "system");
    const server = outputAdapterFor({
        ...settings,
        outputEngine: "local",
        speak: { ...settings.speak, localSource: "server" },
    });
    assert.equal(server.id, "local-server");
    assert.equal(server.capabilities.url, true);
    assert.equal(server.capabilities.model, true);
    assert.equal(server.capabilities.voice, true);
    assert.equal(server.capabilities.format, true);
    assert.equal(server.capabilities.speed, true);
    assert.equal(server.capabilities.rate, undefined);
});

test("local server readiness requires URL and model without a stored key", () => {
    let stored = {
        inputEngine: "local",
        outputEngine: "local",
        transcribe: { localBinary: "whisper-cli", localModel: "ggml.bin" },
        speak: {
            localSource: "server",
            localServerURL: "http://127.0.0.1:8000/v1",
            localServerModel: "local-model",
        },
    };
    const settings = createSettings({
        Value: () => ({
            Get: () => structuredClone(stored),
            Set: (next) => {
                stored = structuredClone(next);
            },
            Version: () => 1,
        }),
    });
    const secrets = { configured: () => false };
    const rt = { settings };
    const status = createVoiceStatus(rt, secrets);
    assert.equal(status.outputReady(), true);
    settings.update((draft) => {
        draft.speak.localServerModel = "";
    });
    assert.equal(status.outputReady(), false);
    settings.update((draft) => {
        draft.speak.localSource = "system";
    });
    assert.equal(status.outputReady(), true);
});
