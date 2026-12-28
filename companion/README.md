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
