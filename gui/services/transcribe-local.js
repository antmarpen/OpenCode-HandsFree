const { encodeBase64 } = require("../lib/base64");
const { yieldToHost } = require("../lib/cooperate");
const { buildMultipart } = require("../lib/multipart");
const { endpoint } = require("../lib/urls");

const TIMEOUT_SECONDS = 180;
/** Multiple of 3 bytes so each chunk is encoded independently without padding. */
const BASE64_CHUNK_BYTES = 48000;

/** Encodes the WAV for stdin in slices so long captures never block the VM. */
async function encodeStdin(audio) {
    if (!audio || audio.length === 0) return "";
    const parts = [];
    for (let from = 0; from < audio.length; from += BASE64_CHUNK_BYTES) {
        const to = Math.min(audio.length, from + BASE64_CHUNK_BYTES);
        parts.push(encodeBase64(audio, from, to));
        if (to < audio.length) await yieldToHost();
    }
    return parts.join("");
}

function windowsScript() {
    return [
        "$ErrorActionPreference='Stop'",
        "$utf8=New-Object System.Text.UTF8Encoding($false)",
        "function Quote-Arg([string]$value) {",
        "  return '\"' + ($value -replace '(\\\\*)\"','$1$1\\\"' -replace '(\\\\+)$','$1$1') + '\"'",
        "}",
        "function Write-Utf8([System.IO.Stream]$stream,[string]$text) {",
        "  $data=$utf8.GetBytes($text)",
        "  $stream.Write($data,0,$data.Length)",
        "  $stream.Flush()",
        "}",
        "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
        "[IO.File]::WriteAllBytes($env:HF_WAV,$bytes)",
        "$outPath=\"$env:HF_BASE.out\"",
        "$errPath=\"$env:HF_BASE.err\"",
        "try {",
        "  $argItems=@('-m',$env:HF_MODEL,'-f',$env:HF_WAV,'-l',$env:HF_LANG,'-nt','-otxt','-of',$env:HF_BASE)",
        "  if ($env:HF_PROMPT) { $argItems += @('--prompt',$env:HF_PROMPT) }",
        "  $argList=$argItems | ForEach-Object { Quote-Arg $_ }",
        "  $proc=Start-Process -FilePath $env:HF_BINARY -ArgumentList $argList -NoNewWindow -Wait -PassThru -RedirectStandardOutput $outPath -RedirectStandardError $errPath",
        "  if ($proc.ExitCode -ne 0) {",
        "    $detail=''",
        "    if (Test-Path -LiteralPath $errPath) { $detail=[IO.File]::ReadAllText($errPath,$utf8) }",
        "    if (-not $detail -and (Test-Path -LiteralPath $outPath)) { $detail=[IO.File]::ReadAllText($outPath,$utf8) }",
        "    if ($detail) { Write-Utf8 ([Console]::OpenStandardError()) $detail }",
        "    exit $proc.ExitCode",
        "  }",
        "  if (Test-Path -LiteralPath $env:HF_TXT) { Write-Utf8 ([Console]::OpenStandardOutput()) ([IO.File]::ReadAllText($env:HF_TXT,$utf8)) }",
        "} finally {",
        "  Remove-Item -LiteralPath $env:HF_WAV,$env:HF_TXT,$outPath,$errPath -Force -ErrorAction SilentlyContinue",
        "}",
    ].join("\n");
}

function posixScript() {
    return [
        "set -u",
        'base="$HF_BASE"',
        'cat > "$base.b64"',
        'if base64 -d < "$base.b64" > "$base.wav" 2>/dev/null; then :; else base64 -D < "$base.b64" > "$base.wav" 2>/dev/null || { echo "base64 decode failed" >&2; rm -f "$base.b64"; exit 1; }; fi',
        'rm -f "$base.b64"',
        'set -- -m "$HF_MODEL" -f "$base.wav" -l "$HF_LANG" -nt -otxt -of "$base"',
        'if [ -n "${HF_PROMPT:-}" ]; then set -- "$@" --prompt "$HF_PROMPT"; fi',
        '"$HF_BINARY" "$@" >/dev/null 2>"$base.err"',
        "code=$?",
        'if [ $code -ne 0 ]; then cat "$base.err" >&2; rm -f "$base.wav" "$base.err" "$base.txt"; exit $code; fi',
        'if [ -f "$base.txt" ]; then cat "$base.txt"; fi',
        'rm -f "$base.wav" "$base.err" "$base.txt"',
    ].join("\n");
}

/**
 * Runs whisper.cpp on 16 kHz mono WAV audio. Psychoscript has no file-write API, so the OS shell
 * writes the WAV into the plugin's temp directory, runs the configured binary, prints the
 * transcript and removes the temporary files.
 */
async function transcribeLocal(rt, audio, input) {
    if (!input.binary) throw new Error(rt.I18n.T("error.localBinaryMissing"));
    if (!input.model) throw new Error(rt.I18n.T("error.localModelMissing"));

    const tempDir =
        typeof rt.App.TempDir === "function" ? String(rt.App.TempDir() || "").replace(/[\\/]+$/, "") : "";
    const id = rt.System.RandomId().replace(/-/g, "");
    const base = `${tempDir ? `${tempDir}/` : ""}voice-${id}`;

    let spec;
    if (rt.App.Platform === "windows") {
        spec = {
            program: "powershell.exe",
            args: ["-NoProfile", "-NonInteractive", "-Command", windowsScript()],
            env: {
                HF_BINARY: input.binary,
                HF_MODEL: input.model,
                HF_LANG: input.language || "auto",
                HF_BASE: base,
                HF_WAV: `${base}.wav`,
                HF_TXT: `${base}.txt`,
                HF_PROMPT: input.prompt || "",
            },
        };
    } else if (rt.App.Platform === "macos" || rt.App.Platform === "linux") {
        spec = {
            program: "/bin/sh",
            args: ["-c", posixScript()],
            env: {
                HF_BINARY: input.binary,
                HF_MODEL: input.model,
                HF_LANG: input.language || "auto",
                HF_BASE: base,
                HF_PROMPT: input.prompt || "",
            },
        };
    } else {
        throw new Error(rt.I18n.T("status.missingLocal"));
    }

    const output = await rt.Process.RunAsync({
        ...spec,
        stdin: await encodeStdin(audio),
        timeout: TIMEOUT_SECONDS,
        encoding: "utf8",
    });
    if (!output.ok) {
        const detail = output.timedOut
            ? rt.I18n.T("error.timedOut")
            : (output.stderr || output.error || output.stdout || "").trim();
        throw new Error(
            `${rt.I18n.T("error.whisperFailed")}: ${detail || rt.I18n.T("error.exitCode", { code: output.code ?? "unknown" })}`
        );
    }
    return String(output.stdout || "").trim();
}

/**
 * Transcribes through a running whisper.cpp server (`whisper-server -m model`).
 * The model stays loaded in that process, so turns skip the per-utterance
 * process start and model load of the CLI path. The host Process API is
 * one-shot with text stdin, so the plugin cannot keep whisper-cli itself warm;
 * a user-run server is the supported warm path.
 */
async function transcribeLocalServer(rt, audio, input) {
    const boundary = `----OpenCodeHandsFree${rt.System.RandomId().replace(/-/g, "")}`;
    const fields = [["response_format", "json"]];
    if (input.language && input.language !== "auto") fields.push(["language", input.language]);
    if (input.prompt) fields.push(["prompt", input.prompt]);
    const body = buildMultipart(boundary, fields, {
        field: "file",
        filename: "audio.wav",
        contentType: "audio/wav",
        bytes: audio,
    });
    const response = await rt.Http.FetchAsync({
        url: endpoint(input.url, "inference"),
        method: "POST",
        headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
        bytes: body,
        timeout: TIMEOUT_SECONDS,
    });
    if (!response.ok) {
        const detail =
            response.status === 0
                ? response.error || rt.I18n.T("error.network")
                : `HTTP ${response.status}: ${(response.text || "").slice(0, 300)}`;
        throw new Error(`${rt.I18n.T("error.whisperFailed")}: ${detail}`);
    }
    let result = response.json;
    if (!result && response.text) {
        try { result = JSON.parse(response.text); } catch { result = {}; }
    }
    return result && typeof result.text === "string" ? result.text.trim() : "";
}

module.exports = { transcribeLocal, transcribeLocalServer, windowsScript, posixScript };
