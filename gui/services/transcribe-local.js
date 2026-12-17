const { encodeBase64 } = require("../lib/base64");

const TIMEOUT_SECONDS = 180;

function windowsScript() {
    return [
        "$ErrorActionPreference='Stop'",
        "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
        "[IO.File]::WriteAllBytes($env:HF_WAV,$bytes)",
        "try {",
        "  $out = & $env:HF_BINARY -m $env:HF_MODEL -f $env:HF_WAV -l $env:HF_LANG -nt -otxt -of $env:HF_BASE 2>&1",
        "  if ($LASTEXITCODE -ne 0) { [Console]::Error.WriteLine(($out | Out-String)); exit $LASTEXITCODE }",
        "  if (Test-Path -LiteralPath $env:HF_TXT) { [Console]::Out.Write([IO.File]::ReadAllText($env:HF_TXT)) }",
        "} finally {",
        "  Remove-Item -LiteralPath $env:HF_WAV -Force -ErrorAction SilentlyContinue",
        "  Remove-Item -LiteralPath $env:HF_TXT -Force -ErrorAction SilentlyContinue",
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
        '"$HF_BINARY" -m "$HF_MODEL" -f "$base.wav" -l "$HF_LANG" -nt -otxt -of "$base" >/dev/null 2>"$base.err"',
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
            },
        };
    } else {
        throw new Error(rt.I18n.T("status.missingLocal"));
    }

    const output = await rt.Process.RunAsync({
        ...spec,
        stdin: encodeBase64(audio),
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

module.exports = { transcribeLocal, windowsScript, posixScript };
