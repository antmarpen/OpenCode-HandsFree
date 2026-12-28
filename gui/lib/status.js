const { inputParserFor, outputParserFor } = require("./parsers");

function createVoiceStatus(rt, secrets) {
    const inputReady = () => {
        const current = rt.settings.get();
        return inputParserFor(current).ready(current, secrets);
    };

    const outputReady = () => {
        const current = rt.settings.get();
        return outputParserFor(current).ready(current, secrets);
    };

    return { inputReady, outputReady };
}

module.exports = { createVoiceStatus };
