const { endpoint } = require("../lib/urls");
const { buildMultipart } = require("../lib/multipart");

/** Multipart request to an OpenAI-compatible `/audio/transcriptions` endpoint. */
async function transcribeCloud(rt, audio, input, apiKey) {
    if (!input.url) {
        throw new Error(rt.I18n.T("error.cloudURLMissing"));
    }
    const boundary = `----OpenCodeHandsFree${rt.System.RandomId().replace(/-/g, "")}`;
    const fields = [["model", input.model || "whisper-1"]];
    if (input.language && input.language !== "auto") {
        fields.push(["language", input.language]);
    }
    if (input.prompt) {
        fields.push(["prompt", input.prompt]);
    }
    const body = buildMultipart(boundary, fields, {
        field: "file",
        filename: "audio.wav",
        contentType: "audio/wav",
        bytes: audio,
    });

    const response = await rt.Http.FetchAsync({
        url: endpoint(input.url, "audio/transcriptions"),
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": `multipart/form-data; boundary=${boundary}`,
        },
        bytes: body,
        timeout: 120,
    });
    if (!response.ok) {
        const detail =
            response.status === 0
                ? response.error || rt.I18n.T("error.network")
                : `HTTP ${response.status}: ${(response.text || "").slice(0, 300)}`;
        throw new Error(detail);
    }
    let result = response.json;
    if (!result && response.text) {
        try {
            result = JSON.parse(response.text);
        } catch {
            result = {};
        }
    }
    return result && typeof result.text === "string" ? result.text.trim() : "";
}

module.exports = { transcribeCloud };
