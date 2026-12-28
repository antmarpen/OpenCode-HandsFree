const { safeURL, isLoopbackURL } = require("../../../../lib/urls");
const { normalizeFormat, normalizeCloudSpeed } = require("../../../../lib/speech-options");
const { normalizeWav } = require("../../../../lib/wav");
const { speakCloud } = require("../../../speech-cloud");

function createLocalServerAdapter(rt) {
    return {
        async speak(parts, ctx) {
            const settings = ctx.settings;
            const url = String(settings.speak.localServerURL || "").trim();
            if (!url) throw new Error(rt.I18n.T("error.localServerURLMissing"));
            if (!isLoopbackURL(url)) {
                throw new Error(rt.I18n.T("error.localServerURLNotLocal"));
            }
            const model = settings.speak.localServerModel.trim();
            if (!model) throw new Error(rt.I18n.T("error.localServerModelMissing"));
            const voice = settings.speak.localServerVoice.trim() || undefined;
            const format = normalizeFormat(settings.speak.localServerFormat);
            const speed = normalizeCloudSpeed(settings.speak.localServerSpeed);
            rt.Console.Log(`voice: speaking local server url=${safeURL(url)}`);
            const requestChunk = (part) => {
                const pending = speakCloud(
                    rt,
                    { text: part, url, model, voice, format, speed },
                    ""
                ).then((result) => {
                    const bytes = normalizeWav(result.bytes);
                    if (!bytes) throw new Error(rt.I18n.T("error.localServerBadAudio"));
                    return { bytes, mime: "audio/wav" };
                });
                // Cancellation may skip awaiting this promise; keep its rejection handled.
                pending.catch(() => {});
                return pending;
            };
            await ctx.playChunks(parts, requestChunk);
        },
        cancel() {},
    };
}

module.exports = { createLocalServerAdapter };
