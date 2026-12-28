// Adapter catalog: selection metadata, capabilities and readiness rules.
const { normalizeLocalSource } = require("./local-tts");

const INPUT_ADAPTERS = [
    {
        id: "local",
        labelKey: "settings.engine.local",
        capabilities: { binary: true, modelPath: true, language: true },
        ready(settings) {
            const transcribe = settings.transcribe;
            return Boolean(transcribe.localBinary.trim() && transcribe.localModel.trim());
        },
    },
    {
        id: "cloud",
        labelKey: "settings.engine.cloud",
        capabilities: {
            provider: true,
            url: true,
            apiKey: true,
            modelPicker: true,
            language: true,
        },
        ready(settings, secrets) {
            const transcribe = settings.transcribe;
            return Boolean(
                transcribe.cloudModel.trim() &&
                    (transcribe.provider ||
                        (transcribe.cloudURL.trim() && secrets.configured("transcribe")))
            );
        },
    },
];

const OUTPUT_ADAPTERS = [
    {
        id: "system",
        scope: "local",
        localSource: "system",
        labelKey: "settings.localSource.system",
        capabilities: { voicePicker: true, rate: true },
        ready() {
            return true;
        },
    },
    {
        id: "program",
        scope: "local",
        localSource: "program",
        labelKey: "settings.localSource.program",
        capabilities: { binary: true, arguments: true },
        ready(settings) {
            return Boolean(String(settings.speak.localCommand || "").trim());
        },
    },
    {
        id: "local-server",
        scope: "local",
        localSource: "server",
        labelKey: "settings.localSource.server",
        capabilities: { url: true, model: true, voice: true, format: true, speed: true },
        ready(settings) {
            const speak = settings.speak;
            return Boolean(
                String(speak.localServerURL || "").trim() && speak.localServerModel.trim()
            );
        },
    },
    {
        id: "cloud",
        scope: "cloud",
        labelKey: "settings.engine.cloud",
        capabilities: {
            provider: true,
            url: true,
            apiKey: true,
            modelPicker: true,
            voice: true,
            format: true,
            speed: true,
        },
        ready(settings, secrets) {
            const speak = settings.speak;
            return Boolean(
                speak.cloudModel.trim() &&
                    (speak.provider ||
                        (speak.cloudURL.trim() && secrets.configured("speak")))
            );
        },
    },
];

function inputAdapterFor(settings) {
    return INPUT_ADAPTERS.find((adapter) => adapter.id === settings.inputEngine) || INPUT_ADAPTERS[0];
}

function outputAdapterFor(settings) {
    if (settings.outputEngine !== "local") {
        return OUTPUT_ADAPTERS.find((adapter) => adapter.id === "cloud");
    }
    const source = normalizeLocalSource(settings.speak.localSource);
    return (
        OUTPUT_ADAPTERS.find((adapter) => adapter.scope === "local" && adapter.localSource === source) ||
        OUTPUT_ADAPTERS[0]
    );
}

function localOutputAdapters() {
    return OUTPUT_ADAPTERS.filter((adapter) => adapter.scope === "local");
}

module.exports = { inputAdapterFor, outputAdapterFor, localOutputAdapters };
