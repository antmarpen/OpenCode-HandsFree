/**
 * Whisper models offered for one-click download. Sizes and SHA-256 digests are
 * the values published for ggerganov/whisper.cpp on Hugging Face; the download
 * script verifies both before the file is moved into place.
 */
const WHISPER_MODELS = [
    {
        id: "tiny",
        file: "ggml-tiny.bin",
        bytes: 77691713,
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    },
    {
        id: "base",
        file: "ggml-base.bin",
        bytes: 147951465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    },
    {
        id: "small",
        file: "ggml-small.bin",
        bytes: 487601967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    },
];

function modelById(id) {
    return WHISPER_MODELS.find((model) => model.id === id) || WHISPER_MODELS[1];
}

function modelURL(model) {
    return `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${model.file}`;
}

function formatMB(bytes) {
    return `${Math.round(bytes / 1000000)} MB`;
}

module.exports = { WHISPER_MODELS, modelById, modelURL, formatMB };
