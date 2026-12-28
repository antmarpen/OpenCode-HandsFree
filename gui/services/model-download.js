const { modelById, modelURL } = require("../lib/model-catalog");

/**
 * Downloads a Whisper model to the exact path the user configured, only when
 * they press the download button (the settings row shows the size first).
 * The shell script downloads to a `.part` file, verifies byte size and
 * SHA-256 against the catalog, and only then moves it into place, so a
 * truncated or tampered file never becomes the configured model.
 */
function windowsDownloadScript() {
    return [
        "$ErrorActionPreference='Stop'",
        "$part=\"$env:HF_DEST.part\"",
        "New-Item -ItemType Directory -Force -Path (Split-Path -Parent $env:HF_DEST) | Out-Null",
        "Invoke-WebRequest -Uri $env:HF_URL -OutFile $part",
        "$size=(Get-Item -LiteralPath $part).Length",
        "if ($size -ne [int64]$env:HF_BYTES) { Remove-Item $part -Force; throw \"size $size != $env:HF_BYTES\" }",
        "$hash=(Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash.ToLower()",
        "if ($hash -ne $env:HF_SHA256) { Remove-Item $part -Force; throw \"sha256 mismatch\" }",
        "Move-Item -LiteralPath $part -Destination $env:HF_DEST -Force",
    ].join("\n");
}

function posixDownloadScript() {
    return [
        "set -eu",
        'mkdir -p "$(dirname "$HF_DEST")"',
        'curl -fL "$HF_URL" -o "$HF_DEST.part"',
        'size=$(wc -c < "$HF_DEST.part" | tr -d " ")',
        'if [ "$size" != "$HF_BYTES" ]; then rm -f "$HF_DEST.part"; echo "size $size != $HF_BYTES" >&2; exit 1; fi',
        'if command -v sha256sum >/dev/null; then hash=$(sha256sum "$HF_DEST.part" | cut -d" " -f1); else hash=$(shasum -a 256 "$HF_DEST.part" | cut -d" " -f1); fi',
        'if [ "$hash" != "$HF_SHA256" ]; then rm -f "$HF_DEST.part"; echo "sha256 mismatch" >&2; exit 1; fi',
        'mv "$HF_DEST.part" "$HF_DEST"',
    ].join("\n");
}

async function downloadModel(rt, modelId, destination) {
    const model = modelById(modelId);
    const dest = String(destination || "").trim();
    if (!dest) throw new Error(rt.I18n.T("settings.downloadModel.needPath"));
    const env = {
        HF_URL: modelURL(model),
        HF_DEST: dest,
        HF_BYTES: String(model.bytes),
        HF_SHA256: model.sha256,
    };
    let spec;
    if (rt.App.Platform === "windows") {
        spec = {
            program: "powershell.exe",
            args: ["-NoProfile", "-NonInteractive", "-Command", windowsDownloadScript()],
            env,
        };
    } else if (rt.App.Platform === "macos" || rt.App.Platform === "linux") {
        spec = { program: "/bin/sh", args: ["-c", posixDownloadScript()], env };
    } else {
        throw new Error(rt.I18n.T("status.missingLocal"));
    }
    const output = await rt.Process.RunAsync({ ...spec, timeout: 1800, encoding: "utf8" });
    if (!output.ok) {
        const detail = (output.stderr || output.error || output.stdout || "").trim();
        throw new Error(detail || rt.I18n.T("error.exitCode", { code: output.code ?? "unknown" }));
    }
    return model;
}

module.exports = { downloadModel, windowsDownloadScript, posixDownloadScript };
