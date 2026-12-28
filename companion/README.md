# Wake listener companion (Windows)

A tiny background listener: say **"hey opencode"** and OpenCode Desktop opens.
It uses the built-in Windows speech recognizer with a grammar containing only
the wake phrase — no model download, a few MB at most.

## Install

1. Copy this `companion/` folder anywhere (for example `C:\Tools\opencode-wake`).
2. Edit `wake-listener.config.json`: set `phrase` / `alsoPhrases` in your
   language, and `openCodeDesktopPath` if the app is not found automatically.
3. Run it once to try:
   `powershell -ExecutionPolicy Bypass -File .\wake-listener.ps1`
4. Auto-start with Windows:
   `powershell -ExecutionPolicy Bypass -File .\wake-listener.ps1 -Install`
   (remove with `-Uninstall`).

## Limits

- It opens OpenCode Desktop; it cannot press the conversation button inside
  the app (no external plugin API). Enable **Conversation mode in new chats**
  in Settings > Voice > Experimental so a fresh chat is ready to talk, and
  optionally the wake-phrase gate inside the plugin.
- Recognition uses the Windows speech language installed on the machine;
  Vietnamese phrases need a matching recognizer or an English phrase.
- The microphone is held by Windows speech recognition while it runs.

## Target: Desktop, CLI or Web

Set `"target": "desktop"` (default) to open OpenCode Desktop,
`"target": "cli"` to open a new terminal running `"cliCommand"`
(default `opencode`), or `"target": "web"` to open the OpenCode web UI
in your browser at `"webURL"` (default `http://127.0.0.1:28894`, the local
address from the opencode pair/web flow on Windows; change it if your web
server listens elsewhere). The web target only opens the URL — start the
OpenCode web server/pairing first if nothing is listening there yet.

## Rust version

`rust/` contains the same listener as a small Rust binary (the plugin itself
stays JavaScript). It drives the same Windows recognizer and reads the same
config file:

```powershell
cd companion\rust
cargo build --release
.\target\release\opencode-wake-listener.exe
```

For auto-start, put a shortcut to the built `.exe` in the Startup folder
(`shell:startup`), or use the PowerShell script's `-Install`.

## What is Rust, what stays JavaScript, and why

Rust (this companion): the background wake listener, plus native utilities
for the hot paths — `verify-model <file> <sha256> <bytes>` (SHA-256 model
verification), `wav-peak <file.wav>` (peak scanning) and `base64 <file>`.
These run on any OS and have unit tests (`cargo test`).

JavaScript (the plugin in `gui/`): everything inside OpenCode Desktop —
conversation loop, dictation, speech, settings UI, WAV trimming/peak scan
and base64 for local transcription. That is not a preference: the host
plugin API only loads Psychoscript (CommonJS JS) and exposes audio/process
through host services, so native code cannot run in-process there. The JS
hot paths are chunked/yielding to stay inside the host's 250 ms budget; the
Rust utilities above cover the same work natively wherever a separate
process is allowed (companion, scripts, CI).
