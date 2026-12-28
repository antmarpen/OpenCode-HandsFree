const { safeURL } = require("../../../../lib/urls");
const { normalizeCloudSpeed } = require("../../../../lib/speech-options");
const { speakCloud } = require("../../../speech-cloud");

function createOpenAISpeechAdapter(rt, credentials) {
    return {
        async speak(parts, ctx) {
            const settings = ctx.settings;
            const resolved = await credentials.resolve(
                "speak",
                settings.speak.provider || undefined
            );
            if (!resolved.key) throw new Error(rt.I18n.T("error.providerNoKey"));
            const url = resolved.baseURL || settings.speak.cloudURL;
            rt.Console.Log(
                `voice: speaking provider=${settings.speak.provider || "manual"} url=${safeURL(url)}`
            );
            const speed = normalizeCloudSpeed(settings.speak.cloudSpeed);
            const requestChunk = (part) => {
                const pending = speakCloud(
                    rt,
                    {
                        text: part,
                        url,
                        model: settings.speak.cloudModel,
                        voice: settings.speak.cloudVoice,
                        format: settings.speak.format,
                        speed,
                    },
                    resolved.key
                );
                // Cancellation may skip awaiting this promise; keep its rejection handled.
                pending.catch(() => {});
                return pending;
            };
            await ctx.playChunks(parts, requestChunk);
        },
        cancel() {},
    };
}

module.exports = { createOpenAISpeechAdapter };
