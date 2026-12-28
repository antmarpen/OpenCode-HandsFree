// Parser catalog: selection metadata, capabilities and readiness rules.
const { normalizeLocalSource } = require("./local-tts");

const INPUT_PARSERS = [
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

const OUTPUT_PARSERS = [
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

function inputParserFor(settings) {
    return INPUT_PARSERS.find((parser) => parser.id === settings.inputEngine) || INPUT_PARSERS[0];
}

function outputParserFor(settings) {
    if (settings.outputEngine !== "local") {
        return OUTPUT_PARSERS.find((parser) => parser.id === "cloud");
    }
    const source = normalizeLocalSource(settings.speak.localSource);
    return (
        OUTPUT_PARSERS.find((parser) => parser.scope === "local" && parser.localSource === source) ||
        OUTPUT_PARSERS[0]
    );
}

function localOutputParsers() {
    return OUTPUT_PARSERS.filter((parser) => parser.scope === "local");
}

module.exports = { inputParserFor, outputParserFor, localOutputParsers };
