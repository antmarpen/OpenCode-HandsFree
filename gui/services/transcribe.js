const { inspect } = require("../lib/wav");
const { errorForLog } = require("../lib/errors");
const { inputAdapterFor } = require("../lib/adapters");
const { createWhisperAdapter } = require("./adapters/inputs/local/whisper");
const { createOpenAITranscribeAdapter } = require("./adapters/inputs/cloud/openai");

function createTranscriber(rt, credentials) {
    const adapters = {
        local: createWhisperAdapter(rt),
        cloud: createOpenAITranscribeAdapter(rt, credentials),
    };

    return async (audio, settings) => {
        if (!audio || audio.byteLength === 0) {
            throw new Error(rt.I18n.T("error.emptyRecording"));
        }
        const stats = inspect(audio, false);
        rt.Console.Log(`voice: clip ${stats.duration.toFixed(2)}s`);
        try {
            const meta = inputAdapterFor(settings);
            const adapter = adapters[meta.id] || adapters.local;
            return await adapter.transcribe(audio, settings);
        } catch (error) {
            rt.Console.Error("voice: transcription failed", errorForLog(error));
            throw error;
        }
    };
}

module.exports = { createTranscriber };
