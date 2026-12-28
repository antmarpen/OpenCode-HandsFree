const { normalizeLocalRate } = require("../../lib/speech-options");

function createOutputSystemParser(rt) {
    return {
        async speak(parts, ctx) {
            const settings = ctx.settings;
            const rate = normalizeLocalRate(settings.speak.localRate);
            const voice = settings.speak.localVoice.trim() || undefined;
            for (const part of parts) {
                if (!ctx.isCurrent()) return;
                const completed = await rt.Audio.SpeakAsync(part, { voice, rate });
                if (!ctx.isCurrent()) return;
                if (!completed) return;
            }
        },
        cancel() {},
    };
}

module.exports = { createOutputSystemParser };
