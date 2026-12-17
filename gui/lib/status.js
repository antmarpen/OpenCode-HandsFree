function createVoiceStatus(rt, secrets) {
    const inputReady = () => {
        const current = rt.settings.get();
        const transcribe = current.transcribe;
        if (current.inputEngine === "local") {
            return Boolean(transcribe.localBinary.trim() && transcribe.localModel.trim());
        }
        return Boolean(
            transcribe.cloudModel.trim() &&
                (transcribe.provider || (transcribe.cloudURL.trim() && secrets.configured("transcribe")))
        );
    };

    const outputReady = () => {
        const current = rt.settings.get();
        if (current.outputEngine === "local") {
            return current.speak.localEnabled;
        }
        const speak = current.speak;
        return Boolean(
            speak.cloudModel.trim() &&
                (speak.provider || (speak.cloudURL.trim() && secrets.configured("speak")))
        );
    };

    return { inputReady, outputReady };
}

module.exports = { createVoiceStatus };
