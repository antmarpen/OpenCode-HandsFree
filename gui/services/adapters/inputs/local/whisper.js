const { transcribeLocal } = require("../../../transcribe-local");

function createWhisperAdapter(rt) {
    return {
        async transcribe(audio, settings) {
            const text = await transcribeLocal(rt, audio, {
                binary: settings.transcribe.localBinary.trim(),
                model: settings.transcribe.localModel.trim(),
                language: settings.transcribe.language,
            });
            return { text };
        },
    };
}

module.exports = { createWhisperAdapter };
