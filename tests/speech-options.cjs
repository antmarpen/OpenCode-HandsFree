const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(file, dependencies = {}) {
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
    });
    return module.exports;
}

const {
    MIN_RATE,
    MAX_RATE,
    clampRate,
    snapRate,
    normalizeLocalRate,
    normalizeCloudSpeed,
} = load("gui/lib/speech-options.js");
const { speakCloud } = load("gui/services/speech-cloud.js");
const { createSettings } = load("gui/lib/settings.js");

test("clamps local rate and cloud speed to the provider range", () => {
    assert.equal(MIN_RATE, 0.25);
    assert.equal(MAX_RATE, 4);
    assert.equal(clampRate("0,5"), 0.5);
    assert.equal(clampRate(0.1), 0.25);
    assert.equal(clampRate(8), 4);
    assert.equal(clampRate(0), null);
    assert.equal(clampRate("fast"), null);
    assert.equal(snapRate(0.30000000000000004), 0.3);
    assert.equal(snapRate(9), 4);
    assert.equal(snapRate(0), null);
    assert.equal(normalizeLocalRate("bad"), 1);
    assert.equal(normalizeLocalRate(0), 1);
    assert.equal(normalizeLocalRate(0.1), 0.25);
});

test("cloud speed is optional and empty values stay unset", () => {
    assert.equal(normalizeCloudSpeed(null), null);
    assert.equal(normalizeCloudSpeed(undefined), null);
    assert.equal(normalizeCloudSpeed(""), null);
    assert.equal(normalizeCloudSpeed("   "), null);
    assert.equal(normalizeCloudSpeed("invalid"), null);
    assert.equal(normalizeCloudSpeed("1,5"), 1.5);
    assert.equal(normalizeCloudSpeed("1,234"), 1.23);
    assert.equal(normalizeCloudSpeed(9), 4);
    assert.equal(normalizeCloudSpeed(0.1), 0.25);
});

test("engine switches read saved settings even when change notifications lack a snapshot", () => {
    let stored = {
        inputEngine: "cloud",
        outputEngine: "cloud",
        transcribe: { provider: "nan", cloudModel: "whisper-large-v3" },
        speak: { provider: "nan", cloudModel: "kokoro", cloudSpeed: 1.5 },
    };
    let notify;
    const settings = createSettings({
        Value: () => ({
            Get: () => structuredClone(stored),
            Set(value) {
                stored = structuredClone(value);
                notify();
            },
            Changed: { Connect: (handler) => { notify = handler; } },
        }),
    });

    for (const field of ["outputEngine", "inputEngine"]) {
        for (const engine of ["local", "cloud"]) {
            settings.update((draft) => { draft[field] = engine; });
            const current = settings.get();
            assert.equal(current[field], engine);
            assert.equal(current.transcribe.provider, "nan");
            assert.equal(current.transcribe.cloudModel, "whisper-large-v3");
            assert.equal(current.speak.provider, "nan");
            assert.equal(current.speak.cloudModel, "kokoro");
            assert.equal(current.speak.cloudSpeed, 1.5);
        }
    }

    // A delayed notification must not undo a newer change from another window.
    const previous = stored;
    stored = { ...stored, outputEngine: "local" };
    notify(previous);
    assert.equal(settings.get().outputEngine, "local");
});

test("settings preserve engines and normalized cloud speed across updates", () => {
    let stored = {
        inputEngine: "cloud",
        outputEngine: "cloud",
        speak: { provider: "prov", cloudSpeed: 1.5 },
    };
    const settings = createSettings({
        Value: () => ({
            Get: () => stored,
            Set: (value) => {
                stored = JSON.parse(JSON.stringify(value));
            },
            Version: () => 1,
        }),
    });
    assert.equal(settings.get().inputEngine, "cloud");
    assert.equal(settings.get().outputEngine, "cloud");
    assert.equal(settings.get().speak.cloudSpeed, 1.5);

    settings.update((draft) => {
        draft.speak.cloudSpeed = 9;
    });
    assert.equal(settings.get().outputEngine, "cloud");
    assert.equal(settings.get().inputEngine, "cloud");
    assert.equal(settings.get().speak.cloudSpeed, 4);

    settings.update((draft) => {
        draft.outputEngine = "local";
    });
    assert.equal(settings.get().outputEngine, "local");
    settings.update((draft) => {
        draft.outputEngine = "cloud";
        draft.speak.cloudSpeed = null;
    });
    assert.equal(settings.get().outputEngine, "cloud");
    assert.equal(settings.get().speak.cloudSpeed, null);
});

test("cloud speech sends speed only when configured", async () => {
    const requests = [];
    const rt = {
        I18n: { T: (key) => key },
        Http: {
            FetchAsync: async (request) => {
                requests.push(request);
                return {
                    ok: true,
                    bytes: new Uint8Array([1, 2, 3]),
                    headers: { "content-type": "audio/mpeg" },
                };
            },
        },
    };

    await speakCloud(rt, { text: "hello", url: "https://api.example/v1", speed: null }, "key");
    await speakCloud(rt, { text: "hello", url: "https://api.example/v1", speed: 1.5 }, "key");
    await speakCloud(rt, { text: "hello", url: "https://api.example/v1", speed: 9 }, "key");

    const bodies = requests.map((request) => JSON.parse(request.body));
    assert.equal("speed" in bodies[0], false);
    assert.equal(bodies[1].speed, 1.5);
    assert.equal(bodies[2].speed, 4);
    assert.equal(bodies[0].response_format, "mp3");
});
