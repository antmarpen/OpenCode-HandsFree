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

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function audioResponse() {
    return {
        ok: true,
        bytes: new Uint8Array([1, 2, 3]),
        headers: { "content-type": "audio/mpeg" },
    };
}

function createWorld() {
    const world = {
        requests: [],
        plays: [],
        toasts: [],
        events: [],
        settings: {
            outputEngine: "cloud",
            speak: {
                provider: "prov",
                cloudURL: "https://api.example/v1",
                cloudModel: "tts-1",
                cloudVoice: "alloy",
                cloudFormat: "mp3",
                format: "mp3",
                cloudSpeed: null,
            },
        },
    };
    const rt = {
        claim: () => true,
        settings: { get: () => world.settings },
        Console: { Log() {}, Warn() {} },
        I18n: { T: (key) => key },
        Toast: { Error: (...args) => world.toasts.push(args) },
        refresh() {},
        Http: {
            FetchAsync: (request) => {
                const pending = deferred();
                const index = world.requests.length;
                world.events.push(`fetch:${index}`);
                world.requests.push({ request, ...pending });
                return pending.promise;
            },
        },
        Audio: {
            PlayBytesAsync: (bytes, mime, options) => {
                const pending = deferred();
                const index = world.plays.length;
                world.events.push(`play:${index}`);
                world.plays.push({ bytes, mime, options, ...pending });
                return pending.promise;
            },
            SetVolume() {},
            Stop() {},
            StopSpeaking() {},
        },
    };
    const credentials = {
        resolve: async () => ({ key: "key", baseURL: "" }),
    };
    return { world, speech: createSpeech(rt, credentials) };
}

const THREE_CHUNKS = [0, 1, 2]
    .map((index) => `${String.fromCharCode(97 + index).repeat(299)}.`)
    .join(" ");

test("prefetches the next cloud chunk while the current chunk plays", async () => {
    const { world, speech } = createWorld();
    const job = speech.speak(THREE_CHUNKS, "reply:prefetch");
    await flush();
    assert.equal(world.requests.length, 1);
    assert.equal(world.plays.length, 0);

    world.requests[0].resolve(audioResponse());
    await flush();
    assert.equal(world.requests.length, 2);
    assert.equal(world.plays.length, 1);
    assert.deepEqual(world.events.slice(0, 3), ["fetch:0", "fetch:1", "play:0"]);

    world.requests[1].resolve(audioResponse());
    await flush();
    assert.equal(world.requests.length, 2);
    assert.equal(world.plays.length, 1);

    world.plays[0].resolve(true);
    await flush();
    assert.equal(world.requests.length, 3);
    assert.equal(world.plays.length, 2);

    world.requests[2].resolve(audioResponse());
    world.plays[1].resolve(true);
    await flush();
    assert.equal(world.plays.length, 3);

    world.plays[2].resolve(true);
    await job;
    assert.equal(world.requests.length, 3);
    assert.equal(world.plays.length, 3);
    assert.deepEqual(world.toasts, []);
    assert.equal(speech.speaking(), false);
});

test("cancelling ignores and handles a pending prefetch rejection", async () => {
    const { world, speech } = createWorld();
    const job = speech.speak(THREE_CHUNKS, "reply:cancel");
    await flush();
    world.requests[0].resolve(audioResponse());
    await flush();
    assert.equal(world.requests.length, 2);
    assert.equal(world.plays.length, 1);

    speech.cancel();
    world.requests[1].reject(new Error("late prefetch failure"));
    world.plays[0].resolve(true);
    await job;
    await flush();

    assert.equal(world.requests.length, 2);
    assert.equal(world.plays.length, 1);
    assert.deepEqual(world.toasts, []);
    assert.equal(speech.speaking(), false);
});

test("a failing prefetch is reported after the current chunk finishes", async () => {
    const { world, speech } = createWorld();
    const job = speech.speak(THREE_CHUNKS, "reply:error");
    await flush();
    world.requests[0].resolve(audioResponse());
    await flush();
    world.requests[1].reject(new Error("provider down"));
    world.plays[0].resolve(true);
    await job;

    assert.equal(world.requests.length, 2);
    assert.equal(world.plays.length, 1);
    assert.equal(world.toasts.length, 1);
    assert.equal(world.toasts[0][0], "status.speakFailed");
    assert.equal(world.toasts[0][1], "provider down");
    assert.equal(speech.speaking(), false);
});
