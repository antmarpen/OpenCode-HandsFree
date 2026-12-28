const { safeURL } = require("../lib/urls");
const { inspect } = require("../lib/wav");
const { errorForLog } = require("../lib/errors");
const { transcribeLocal, transcribeLocalServer } = require("./transcribe-local");
const { transcribeCloud } = require("./transcribe-cloud");
const { vocabularyPrompt, applyReplacements } = require("../lib/vocabulary");

function createTranscriber(rt, credentials) {
    return async (audio, settings) => {
        if (!audio || audio.byteLength === 0) {
            throw new Error(rt.I18n.T("error.emptyRecording"));
        }
        const stats = inspect(audio, false);
        rt.Console.Log(`voice: clip ${stats.duration.toFixed(2)}s`);
        const vocabulary = settings.transcribe.vocabulary || "";
        const prompt = vocabularyPrompt(vocabulary);
        try {
            if (settings.inputEngine === "local") {
                if ((settings.transcribe.localServerURL || "").trim()) {
                    const text = await transcribeLocalServer(rt, audio, {
                        url: (settings.transcribe.localServerURL || "").trim(),
                        language: settings.transcribe.language,
                        prompt,
                    });
                    return { text: applyReplacements(text, vocabulary) };
                }
                const text = await transcribeLocal(rt, audio, {
                    binary: settings.transcribe.localBinary.trim(),
                    model: settings.transcribe.localModel.trim(),
                    language: settings.transcribe.language,
                    prompt,
                });
                return { text: applyReplacements(text, vocabulary) };
            }

            const resolved = await credentials.resolve(
                "transcribe",
                settings.transcribe.provider || undefined
            );
            if (!resolved.key) {
                throw new Error(rt.I18n.T("error.providerNoKey"));
            }
            const url = resolved.baseURL || settings.transcribe.cloudURL;
            rt.Console.Log(
                `voice: transcribing provider=${settings.transcribe.provider || "manual"} url=${safeURL(url)}`
            );
            const text = await transcribeCloud(
                rt,
                audio,
                {
                    url,
                    model: settings.transcribe.cloudModel,
                    language: settings.transcribe.language,
                    prompt,
                },
                resolved.key
            );
            return { text: applyReplacements(text, vocabulary) };
        } catch (error) {
            rt.Console.Error("voice: transcription failed", errorForLog(error));
            throw error;
        }
    };
}

module.exports = { createTranscriber };
