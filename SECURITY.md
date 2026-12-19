# Security policy

## Supported versions

Only the latest `0.2.x` release receives security fixes. The `0.2.x` line targets OpenCode Desktop 2.6.4+ (plugin contract `1.22`). Desktop 2.5.x users are served by the frozen `0.1.1` legacy line (`legacy-2.5` branch / `legacy` npm tag); it does not receive active security updates, so upgrading to Desktop 2.6.4+ is recommended.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: **Security → Advisories → Report a vulnerability** on
<https://github.com/antmarpen/OpenCode-HandsFree/security/advisories/new>.

Do not open a public issue for a security problem, and never include API keys, tokens, audio recordings or personal paths in a report.

## How the plugin handles secrets

- API keys entered in **Settings > Voice** are stored in the operating system keychain through the host `Secrets` service. The keychain is fail-closed: if it is unavailable, saving the key fails instead of falling back to plain text. Keys are never written to `opencode.json` or to the logs.
- OpenCode provider credentials are resolved by the server half on demand; the plugin never copies them into its own storage.
- Cloud TTS bytes go straight from the HTTP response to `Audio.PlayBytesAsync`; the plugin never writes an intermediate playback file. Local OS speech uses `Audio.SpeakAsync` directly. The host player may stage bytes in its own internal temp media store on some platforms.
- Local whisper.cpp runs through the host `Process` service; the OS shell writes the input WAV (and the transcript while the command runs) only to the plugin temp directory and removes it after each request.

## Scope

In scope: the Psychoscript plugin source in `gui/`, the server half in `src/`, the published package contents and the documentation in this repository.

Out of scope: OpenCode Desktop itself, `whisper.cpp`, the operating system speech synthesizer, and third-party OpenAI-compatible providers. Report those to their own maintainers.
