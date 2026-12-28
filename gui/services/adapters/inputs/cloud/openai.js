const { safeURL } = require("../../../../lib/urls");
const { transcribeCloud } = require("../../../transcribe-cloud");

function createOpenAITranscribeAdapter(rt, credentials) {
    return {
        async transcribe(audio, settings) {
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
                },
                resolved.key
            );
            return { text };
        },
    };
}

module.exports = { createOpenAITranscribeAdapter };
