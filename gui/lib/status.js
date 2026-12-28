const { inputAdapterFor, outputAdapterFor } = require("./adapters");

function createVoiceStatus(rt, secrets) {
    const inputReady = () => {
        const current = rt.settings.get();
        return inputAdapterFor(current).ready(current, secrets);
    };

    const outputReady = () => {
        const current = rt.settings.get();
        return outputAdapterFor(current).ready(current, secrets);
    };

    return { inputReady, outputReady };
}

module.exports = { createVoiceStatus };
