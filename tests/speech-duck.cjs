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

function createWorld({ liveVolume = true, throwOnSetVolume = false } = {}) {
    const world = {
        volumes: [],
        pauses: 0,
        resumes: 0,
        plays: [],
        stops: 0,
        settings: {
            outputEngine: "cloud",
            speak: {
                provider: "prov",
                cloudURL: "https://api.example/v1",
                cloudModel: "tts-1",
                cloudVoice: "alloy",
                format: "mp3",
                cloudSpeed: null,
            },
        },
    };
    const audio = {
        PlayBytesAsync: (bytes, mime, options) => {
            const pending = deferred();
            world.plays.push({ bytes, mime, options, ...pending });
            return pending.promise;
        },
        Stop() {
            world.stops += 1;
            for (const play of world.plays) play.resolve(false);
        },
        StopSpeaking() {},
    };
    if (liveVolume) {
        audio.SetVolume = (value) => {
            if (throwOnSetVolume) throw new Error("no live gain");
            world.volumes.push(value);
        };
    }
    audio.Pause = () => {
        world.pauses += 1;
    };
    audio.Resume = () => {
        world.resumes += 1;
    };

    const rt = {
        claim: () => true,
        settings: { get: () => world.settings },
        Console: { Log() {}, Warn() {} },
        I18n: { T: (key) => key },
        Toast: { Error() {} },
        refresh() {},
        Http: {
            FetchAsync: async () => audioResponse(),
        },
        Audio: audio,
    };
    const credentials = { resolve: async () => ({ key: "key", baseURL: "" }) };
    return { world, speech: createSpeech(rt, credentials) };
}

test("duck lowers live volume while the reply plays and restores it after silence", async () => {
    const { world, speech } = createWorld();
    const job = speech.speak("hello there", "reply:live");
    await flush();
    assert.equal(world.plays.length, 1);
    assert.equal(world.plays[0].options.volume, 1);

    speech.duck();
    assert.deepEqual(world.volumes, [0.3]);
    assert.equal(world.pauses, 0, "live volume is preferred over pausing the clip");

    speech.restore();
    assert.deepEqual(world.volumes, [0.3, 1]);
    assert.equal(world.resumes, 0);

    world.plays[0].resolve(true);
    await job;
});

test("duck pauses the active clip when the host has no live volume method", async () => {
    const { world, speech } = createWorld({ liveVolume: false });
    const job = speech.speak("hello there", "reply:fallback");
    await flush();
    assert.equal(world.plays.length, 1);

    speech.duck();
    assert.equal(world.pauses, 1);
    speech.duck();
    assert.equal(world.pauses, 1, "pausing twice is a no-op");

    speech.restore();
    assert.equal(world.resumes, 1);
    speech.restore();
    assert.equal(world.resumes, 1, "resuming twice is a no-op");

    world.plays[0].resolve(true);
    await job;
    assert.equal(speech.speaking(), false);
});

test("a failing SetVolume falls back to pausing instead of breaking the turn", async () => {
    const { world, speech } = createWorld({ throwOnSetVolume: true });
    const job = speech.speak("hello there", "reply:throw");
    await flush();
    assert.equal(world.plays.length, 1);

    assert.doesNotThrow(() => speech.duck());
    assert.equal(world.pauses, 1);

    speech.restore();
    assert.equal(world.resumes, 1);

    world.plays[0].resolve(true);
    await job;
});

test("a duck that starts before playback pauses the clip once it begins", async () => {
    const world = {
        pauses: 0,
        resumes: 0,
        plays: [],
        settings: {
            outputEngine: "cloud",
            speak: {
                provider: "prov",
                cloudURL: "https://api.example/v1",
                cloudModel: "tts-1",
                cloudVoice: "alloy",
                format: "mp3",
                cloudSpeed: null,
            },
        },
    };
    const fetch = deferred();
    const speech = createSpeech(
        {
            claim: () => true,
            settings: { get: () => world.settings },
            Console: { Log() {}, Warn() {} },
            I18n: { T: (key) => key },
            Toast: { Error() {} },
            refresh() {},
            Http: { FetchAsync: () => fetch.promise },
            Audio: {
                PlayBytesAsync: (bytes, mime, options) => {
                    const pending = deferred();
                    world.plays.push({ bytes, mime, options, ...pending });
                    return pending.promise;
                },
                Pause: () => {
                    world.pauses += 1;
                },
                Resume: () => {
                    world.resumes += 1;
                },
                Stop() {},
                StopSpeaking() {},
            },
        },
        { resolve: async () => ({ key: "key", baseURL: "" }) }
    );
    const job = speech.speak("hello there", "reply:early");
    await flush();
    assert.equal(world.plays.length, 0);
    speech.duck();
    assert.equal(world.pauses, 0, "nothing is playing yet");

    fetch.resolve(audioResponse());
    await flush();
    assert.equal(world.plays.length, 1);
    assert.equal(world.pauses, 1, "the clip pauses as soon as it starts");

    speech.restore();
    assert.equal(world.resumes, 1);
    world.plays[0].resolve(true);
    await job;
});
