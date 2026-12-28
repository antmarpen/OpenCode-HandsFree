const { createLocalSpeech } = require("../../../speech-local");
const { parseArgs } = require("../../../../lib/local-tts");

function createProgramAdapter(rt) {
    const localSpeech = createLocalSpeech(rt);
    return {
        async speak(parts, ctx) {
            const command = String(ctx.settings.speak.localCommand || "").trim();
            if (!command) throw new Error(rt.I18n.T("error.localCommandMissing"));
            const args = parseArgs(ctx.settings.speak.localArgs);
            if (args === null) throw new Error(rt.I18n.T("error.localArgsInvalid"));
            const requestChunk = (part) => {
                const pending = localSpeech.synthesize(part, command, args);
                // Cancellation may skip awaiting this promise; keep its rejection handled.
                pending.catch(() => {});
                return pending;
            };
            await ctx.playChunks(parts, requestChunk);
        },
        cancel() {
            localSpeech.cancel();
        },
    };
}

module.exports = { createProgramAdapter };
