const { endpoint } = require("../lib/urls");
const { normalizeCloudSpeed } = require("../lib/speech-options");

const MIME = {
    wav: "audio/wav",
    mp3: "audio/mpeg",
    opus: "audio/ogg",
    aac: "audio/aac",
    flac: "audio/flac",
    pcm: "audio/L16",
};

/** Requests speech from an OpenAI-compatible `/audio/speech` endpoint. */
async function speakCloud(rt, input, apiKey) {
    if (!input.url) {
        throw new Error(rt.I18n.T("error.cloudURLMissing"));
    }
    const format = String(input.format || "mp3").replace(/^\./, "");
    const body = {
        model: input.model || "tts-1",
        input: input.text,
        voice: input.voice || "alloy",
        response_format: format,
    };
    const speed = normalizeCloudSpeed(input.speed);
    if (speed !== null) body.speed = speed;
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const response = await rt.Http.FetchAsync({
        url: endpoint(input.url, "audio/speech"),
        method: "POST",
        headers,
        body: JSON.stringify(body),
        responseType: "bytes",
        timeout: 120,
    });

    if (!response.ok) {
        if (response.status === 0) {
            throw new Error(`HTTP 0: ${response.error || rt.I18n.T("error.network")}`);
        }
        throw new Error(`HTTP ${response.status}: body omitted`);
    }

    const bytes = response.bytes;
    if (!bytes || bytes.byteLength === 0) {
        throw new Error(rt.I18n.T("error.cloudNoAudio"));
    }
    const contentType =
        response.headers && typeof response.headers["content-type"] === "string"
            ? response.headers["content-type"].split(";")[0].trim()
            : "";
    if (contentType === "application/json" || contentType.startsWith("text/")) {
        throw new Error(rt.I18n.T("error.cloudBadType"));
    }
    const mime = contentType.startsWith("audio/") ? contentType : (MIME[format] ?? "audio/mpeg");
    return { bytes, mime };
}

module.exports = { speakCloud };
