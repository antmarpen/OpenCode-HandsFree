const { endpoint } = require("../lib/urls");

const PATTERNS = {
    transcribe: /whisper|transcrib|speech-to-text|\bstt\b/i,
    speak: /tts|text-to-speech|\baudio\b|\bvoice\b|\bspeech\b/i,
};

/** Lists every model, with the likely audio models first, keeping friendly names. */
function createModelLister(rt, credentials) {
    return async (input) => {
        const resolved = await credentials.resolve(input.slot, input.providerID);
        if (!resolved.key) {
            throw new Error(rt.I18n.T("error.providerNoKey"));
        }
        const url = resolved.baseURL || input.url;
        if (!url) {
            throw new Error(rt.I18n.T("error.cloudURLMissing"));
        }

        const response = await rt.Http.FetchAsync({
            url: endpoint(url, "models"),
            method: "GET",
            headers: { Authorization: `Bearer ${resolved.key}` },
            timeout: 30,
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${(response.text || "").slice(0, 300)}`);
        }

        const payload = response.json || {};
        const list = Array.isArray(payload.data) ? payload.data : [];
        const byID = new Map();
        for (const item of list) {
            if (!item || typeof item.id !== "string" || !item.id) continue;
            const name =
                typeof item.name === "string"
                    ? item.name
                    : typeof item.display_name === "string"
                      ? item.display_name
                      : undefined;
            byID.set(item.id, name ? { id: item.id, name } : { id: item.id });
        }

        const pattern = PATTERNS[input.slot];
        const likely = (model) =>
            pattern.test(model.id) || (model.name ? pattern.test(model.name) : false);
        const models = [...byID.values()].sort((a, b) => {
            const rank = Number(likely(b)) - Number(likely(a));
            return rank !== 0 ? rank : a.id.localeCompare(b.id);
        });
        return { models };
    };
}

module.exports = { createModelLister };
