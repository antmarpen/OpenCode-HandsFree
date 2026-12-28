const { inspect } = require("../lib/wav");
const { errorForLog } = require("../lib/errors");
const { inputParserFor } = require("../lib/parsers");
const { createInputLocalParser } = require("./parsers/input-local");
const { createInputCloudParser } = require("./parsers/input-cloud");

function createTranscriber(rt, credentials) {
    const parsers = {
        local: createInputLocalParser(rt),
        cloud: createInputCloudParser(rt, credentials),
    };

    return async (audio, settings) => {
        if (!audio || audio.byteLength === 0) {
            throw new Error(rt.I18n.T("error.emptyRecording"));
        }
        const stats = inspect(audio, false);
        rt.Console.Log(`voice: clip ${stats.duration.toFixed(2)}s`);
        try {
            const meta = inputParserFor(settings);
            const parser = parsers[meta.id] || parsers.local;
            return await parser.transcribe(audio, settings);
        } catch (error) {
            rt.Console.Error("voice: transcription failed", errorForLog(error));
            throw error;
        }
    };
}

module.exports = { createTranscriber };
