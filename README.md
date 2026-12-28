# opencode-handsfree

Hands-free bidirectional voice for **OpenCode Desktop 2.6.4+**: native Psychoscript GUI plugin and small server half. Older Desktop 2.5.x installs are served by the frozen legacy `0.1.1` release.

[![CI](https://github.com/antmarpen/OpenCode-HandsFree/actions/workflows/ci.yml/badge.svg)](https://github.com/antmarpen/OpenCode-HandsFree/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode-Desktop-blue)](https://opencode.ai)

[English](README.md) | [Español](README.es.md)

## What it does

- **Dictation**: records the microphone, transcribes it with a local speech-to-text model or an OpenAI-compatible provider, and leaves the text in the composer.
- **Spoken replies**: reads each assistant text block aloud with the operating system voice or a cloud text-to-speech engine.
- **Conversation mode (experimental)**: listens on its own, closes the turn when it detects silence, sends the message, reads the reply, and starts listening again.
- **Per-chat switches** for input and output, persisted per session, plus a settings page under **Settings > Voice**.

## Requirements

- **OpenCode Desktop 2.6.4 or newer** for the Psychoscript plugin in `gui/` (`plugin.toml` + `init.js`/`app.js`), which targets plugin contract `1.22`. Desktop 2.5.x must use the legacy `0.1.1` release (`legacy` npm tag / `legacy-2.5` branch); that legacy code is not part of `main`.
- **Platform**: only Windows has been tested at runtime. The macOS and Linux local engine paths exist in the code but have not been verified; CI only checks typechecking and GUI checks on Linux.
- **Node.js** `20.19+` or `22.12+` for development and typechecking.
- **Local dictation** (optional): a speech-to-text CLI compatible with `whisper.cpp` (`whisper-cli`, `main.exe`, ...) and a `ggml-*.bin` model. The plugin records 16 kHz mono WAV, so no ffmpeg is needed.
- **Local replies** (optional): SAPI voices on Windows, `say` on macOS, `espeak-ng` on Linux, or a local TTS command (see below).
- **Cloud** (optional): any provider that implements the OpenAI `/audio/transcriptions` and `/audio/speech` contract.

## Versioning and Desktop support

The plugin follows Semantic Versioning and keeps two release lines while both OpenCode Desktop generations coexist:

| Release line | OpenCode Desktop | Branch | npm tag | Install |
| --- | --- | --- | --- | --- |
| `0.2.x` (current) | 2.6.4+ | `main` | `latest` | `opencode plugin add opencode-handsfree@latest` |
| `0.1.x` (maintenance) | 2.5.x | `legacy-2.5` | `legacy` | `opencode plugin add opencode-handsfree@legacy` |

- The jump from `0.1.x` to `0.2.x` is the plugin format change: Desktop 2.5.x loads the legacy Electron/Solid bundle, while Desktop 2.6.4+ loads the Psychoscript plugin from `gui/` (`plugin.toml`). One npm version cannot expose both formats because `./gui-experimental` can only resolve to one target.
- `main` only contains the Desktop 2.6.4+ Psychoscript plugin and server half; the legacy code is frozen at `0.1.1` on the `legacy-2.5` branch. `latest` tracks the 2.6.4+ line, and Desktop 2.5.x users must pin the legacy line with the `legacy` dist-tag or an exact `0.1.x` version (currently `0.1.1`).
- The `0.1.x` line receives compatibility fixes only; new features land on the 2.6.4+ line. When 2.5.x support ends, the `legacy-2.5` branch and the `legacy` dist-tag can be retired without changing the 2.6.4+ line.

## How it works

OpenCode Desktop 2.6.4+ runs the plugin as a **Psychoscript** plugin: `init.js` is the per-window half and `app.js` is the per-process coordinator.

1. The host `Audio` service records 16 kHz mono WAV and reports the live RMS level.
2. The window transcribes it through the host `Http` service (cloud) or a supervised `Process` (local whisper.cpp), reusing OpenCode provider credentials through the server half's RPC.
3. The text goes to the chat composer, or is sent as a prompt through the server API when auto-send is on.
4. When the assistant finishes a text block, the plugin reads it with the host OS voice (`Audio.SpeakAsync`) or cloud TTS (`Http.FetchAsync` + `Audio.PlayBytesAsync`). The app half deduplicates replies across windows.
5. Conversation mode chains those steps: it listens in turns, closes the turn on silence, trims leading silence, sends the prompt, reads the reply and listens again.

API keys live in the operating system keychain through the host `Secrets` service. The manifest declares the privileged capabilities the plugin uses (`microphone`, `process`, `network`, `secrets`, `server-write`) and OpenCode asks for approval before running it.

The legacy `0.1.x` line (Desktop 2.5.x) lives on the `legacy-2.5` branch and is published under the `legacy` npm tag; `main` contains only the 2.6.4+ plugin.

## Install

### From npm (recommended)

The Psychoscript plugin is plain JavaScript and needs no build step on your machine.

```sh
opencode plugin add opencode-handsfree@latest
```

Use `@latest` so OpenCode follows new npm releases, checks for updates on startup and about every 24 hours, and reloads the plugin automatically. Pin a specific version instead if you want to update manually.

OpenCode Desktop 2.6.4+ shows a trust prompt listing the plugin's capabilities; choose **Enable**. After changing plugin files it asks again. It also loads plugins copied to the Rune data folder (`%APPDATA%\rune-opencode\plugins\opencode-handsfree` on Windows) or passed with `opencode-desktop --plugin-dir <folder>`.

On **OpenCode Desktop 2.5.x** install the legacy `0.1.1` line explicitly:

```sh
opencode plugin add opencode-handsfree@legacy
```

Or add it to the `plugins` array of your **global** `opencode.jsonc` (usually `%USERPROFILE%\.config\opencode\opencode.jsonc` on Windows or `~/.config/opencode/opencode.jsonc` elsewhere):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-handsfree@latest"]
}
```

Restart OpenCode Desktop after the first install.

### From source

For development on 2.6+, load `gui/` directly in a Rune desktop dev build or hot-reload build:

```powershell
git clone https://github.com/antmarpen/OpenCode-HandsFree.git
cd opencode-handsfree
npm ci
npm run dev
```

`npm run dev` launches OpenCode Desktop with `--plugin-dir gui --plugin-hot`, so saving a file in `gui/` reloads the plugin without restarting the app. It finds `opencode-desktop` on `PATH` or in the default Windows install folder; set `OPENCODE_DESKTOP_BIN` to point at another executable, or pass the flags yourself:

```powershell
opencode-desktop --plugin-dir gui --plugin-hot
```

The plugin reads its source directly and reloads on save in dev builds or with `--plugin-hot`. It needs no build step, and the package's `./gui-experimental` export points to `gui/plugin.toml` for Desktop 2.6.4+.

## Usage

### Shortcuts and commands

| Action | How |
| --- | --- |
| Start or stop dictation | `mod+shift+space`, `/dictate`, or the microphone icon |
| Dictate with an empty prompt | `Enter` |
| Turn voice on or off for this chat | `/voice on`, `/voice off` |
| Pick a direction | `/voice input`, `/voice output` |
| Open the settings page | `/voice settings` |
| Read or silence replies | `/speak`, `/shush` |
| Cancel recording or transcription | `Escape` (otherwise it interrupts the session as usual) |

With `autoSend` off, the transcript is inserted into the composer for review. With it on, the message is sent as soon as the transcription finishes.

### Composer pill

- The plugin draws a floating voice control above the composer inside the chat column, using the accent and secondary colors from **Settings > Voice > Experimental > Appearance** (blue and white by default). It stays centered when the sidebar or side panel opens or closes, and can be dragged; its vertical offset is kept until restart.
- Idle and armed states show a compact circular button; recording and voice states expand into a pill with the live waveform and a cancel button; processing shows the working animation and stop button; conversation listening shows the animated orb. The microphone is only shown when dictation has a provider configured and the chat's dictation switch is on.
- While a reply is being read, the control switches to a stop-speaking pill that cuts the queued audio and the current playback.
- In conversation mode the control switches to the conversation icon or orb; pressing the orb starts the loop.

| Recording | Transcribing | Conversation mode |
| --- | --- | --- |
| ![Composer pill while recording](docs/screenshots/dictate-recording.png) | ![Composer pill while transcribing](docs/screenshots/dictate-transcribe.png) | ![Composer pill in conversation mode](docs/screenshots/conversation.png) |

### Chat header

- The gear is always visible and opens a popover with the two switches (input and output) aligned right and a link to **Settings > Voice**.
- The microphone and speech-bubble icons appear only when their direction is configured.
- Every chat keeps its own switches through the plugin session store; new chats inherit the defaults from the settings.
- The dictation switch is the single gate: when it is off there is no microphone icon, `Enter` and the shortcut do not dictate, and turning it off while recording or transcribing cancels the work.

![Chat header voice menu](docs/screenshots/session-header-options.png)

### Conversation mode

- It drives the microphone, the assistant turn and the playback as a single loop. While it is on, the input and output switches stay locked together.
- While a reply is being read, a short sound such as a cough lowers cloud playback to 30% with the host `Audio.SetVolume` method and restores full volume after about 700 ms of silence; sustained voice (about 600 ms voiced) stops playback and continues your turn. On hosts without live clip volume (or when the call fails) the active clip is paused and resumed instead. Local OS speech (`SpeakAsync`) cannot be ducked, so barge-in still stops it.
- A reply that becomes ready while you are already talking waits in memory and is read once you stop, so it never covers your voice.
- While a reply plays, the floating control switches to its stop-speaking pill.
- `Escape`, `/voice off`, or pressing the pill again stops the loop and leaves the mode ready to start over.
- Switching to another chat pauses the loop and releases the microphone; coming back resumes it. Reading keeps playing while you change chats. The 2.6+ host capture API returns one buffer per turn, so the loop listens in captures and trims silence after closing each turn; headphones are recommended on speakers.

## Settings > Voice

The page keeps the input, output and conversation sections and also sets the defaults for the per-chat switches.

Manual API keys are stored in the operating system keychain through the host `Secrets` service and are never written to `opencode.json` or the logs. The keychain is fail-closed; settings and keys from the legacy 0.1.1 plugin are not migrated, so re-enter them after upgrading.

### Input

![Input settings](docs/screenshots/settings-input.png)

- Engine: `Local` or `Cloud`.
- Microphone: any input device or the system default.
- Provider: reuse an OpenCode provider (its base URL and credential are used automatically, so no URL or key is needed) or `Manual` with the plugin's own URL and key.
- Models load only after the provider or URL/key is set. Changing the provider clears the selected model. The picker is a searchable dialog that lists every model (audio models first); if the provider returns models you must pick one, and the text field is only a fallback when none load.
- Local engine: path or command of the speech-to-text binary, model file and language.

* * *

### Output

![Output settings](docs/screenshots/settings-output.png)

- Engine: `Local` or `Cloud`.
- Output device: not available on OpenCode Desktop 2.6.4+ yet because the host `Audio` service has no output-device API; playback uses the system default output.
- Cloud: model, voice, speed and response format, with the same provider/manual rules as input. `mp3` is the default because it is much smaller than WAV; switch to `wav` if a provider does not accept MP3. The speed slider and numeric field accept 0.25–4; an empty field uses the provider default. Long replies prefetch the next chunk while the current one plays.
- Local: the system voice must be enabled explicitly before replies can be read; voices are listed from the OS and the rate is a multiplier (1 is normal, 0.5 slower, 2 faster) adjusted with a slider and numeric field.
- Local TTS command (optional): set **Local TTS command** to a program such as a [VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS) wrapper for a natural Vietnamese voice instead of the OS voice. The command receives each text chunk as UTF-8 on stdin and must print base64-encoded WAV audio to stdout; the next chunk is synthesized while the current one plays. Leave it empty to use the system voice. Only run commands you trust: the plugin executes the configured program with your user permissions.
- Fast reading mode (optional): reads about 35% faster and starts with a very short first chunk so audio begins almost immediately.
- **Test** plays a short sample with the current output settings.

* * *

### Experimental

![Experimental settings](docs/screenshots/settings-experimental.png)

- Start new chats in conversation mode.
- Silence after speech that closes a turn (1200 ms by default).
- Close the microphone while the window is not focused.
- Echo guard (on by default): while a reply plays, only clearly louder sound counts as your voice, so speakers are less likely to interrupt themselves. Turn it off with headphones if barge-in feels hard.
- Wake phrase (optional): conversation turns are only sent after the configured phrase (default "hey opencode"); say it alone or followed by the command, and the conversation stays awake for a minute after each turn. Matching ignores case, punctuation and diacritics. Note the microphone still captures and transcribes each turn to check for the phrase, so this gates what reaches the agent rather than saving battery.
- Warm local transcription (optional): run `whisper-server -m <model> --port 8080` from whisper.cpp and set **Whisper server URL** to `http://127.0.0.1:8080`. The model stays loaded in that server, so turns skip starting `whisper-cli` and reloading the model. The host Process API is one-shot, so the plugin cannot keep `whisper-cli` itself warm.
- Model download: pick tiny (78 MB), base (148 MB) or small (488 MB), set the model path, then press **Download**. Nothing downloads until you press it; the file comes from `ggerganov/whisper.cpp` on Hugging Face and its size and SHA-256 are verified before it is moved into place.
- Voice commands (on by default): in conversation mode, saying stop / repeat / slower / faster (English, Vietnamese or Spanish, whole utterance) controls playback instead of reaching the agent.
- Live captions (on by default): the latest heard or spoken text shows next to the floating control.
- Wake acknowledgement (on by default): saying the wake phrase on its own gets a short spoken "mm-hmm, listening" (localized) through the configured voice; its echo is dropped instead of reaching the agent.
- Idle timeout (5 minutes by default, 0 disables): after that much silence the conversation stops holding the microphone and returns to idle; start it again from the control or the background wake listener.
- Adaptive noise floor (on by default, strength 1–5): conversation mode measures the steady room-noise level and raises the voice threshold above it, so a fan, traffic or café murmur does not false-trigger a turn; estimation pauses while a reply plays. This is level gating only — it does not remove noise from the audio and is not echo cancellation (AEC) or a denoise model, so loud intermittent noise can still trigger, and very loud steady noise can make quiet speech harder to detect (lower the strength then).
- Personal vocabulary: list words and names to recognize (comma-separated, e.g. `OpenCode, VieNeu-TTS`) and optional replacements (`open code => OpenCode`) under **Settings > Voice**. The list is passed to Whisper as its initial prompt on every path that supports it (local `whisper-cli --prompt`, whisper-server, and the cloud transcription `prompt` parameter), and replacements also fix the finished transcript (case-insensitive, whole phrase).
- Background wake listener (Windows, optional): see `companion/` — say "hey opencode" to open OpenCode Desktop, the OpenCode CLI, or the OpenCode web UI in the browser (configurable target and web URL, default `http://127.0.0.1:28894`); PowerShell and Rust versions, built-in Windows speech recognition, optional auto-start.
- Appearance: accent and secondary colors for the voice controls, with presets or custom hex colors and a live recording-pill preview.

## Development

```powershell
npm run dev         # launch Desktop 2.6.4+ with gui/ in hot-reload mode
npm run typecheck   # server TS + Psychoscript checkJs + GUI syntax/locales checks
npm run check:gui   # syntax + locale parity + manifest checks for gui/
```

The Psychoscript plugin in `gui/` needs no build step: run `npm run dev` and edit its JavaScript/JSON/SVG files; saving hot-reloads the plugin in OpenCode Desktop 2.6.4+. There is no automated host test suite yet; pure helpers are kept free of host APIs so they can be tested directly. `npm run typecheck` includes `tsc --noEmit -p tsconfig.gui.json` with `checkJs` enabled against the 2.6.4 authoring declarations.

## Project structure

- `src/index.ts`, `src/rpc.ts`: shared server half (plugin id and the credential RPC).
- `gui/plugin.toml`, `gui/init.js`, `gui/app.js`: Psychoscript plugin for OpenCode Desktop 2.6.4+ (window half and app coordinator).
- `gui/lib/`: pure helpers (`text`, `wav`, `base64`, `multipart`, `urls`, `settings`, `flags`, `status`, `runtime`).
- `gui/services/`: keychain state, credentials, providers, models, transcription (local and cloud), speech (OS and cloud), delivery, dictation and conversation loop.
- `gui/window/`: commands, header slot/popover, composer pills, replies queue and the settings page (editors, controls, view).
- `gui/locales/`, `gui/icons/`: English/Spanish catalogs and the plugin's SVG icons.

## Security

- OpenCode Desktop 2.6.4+ stores API keys in the OS keychain through the `Secrets` service (fail-closed) and requires the user to approve the declared capabilities before running the plugin.
- Provider credentials are resolved on demand through the local server half's RPC, so the plugin never copies them into its own storage.
- Cloud TTS bytes go straight from the HTTP response to `Audio.PlayBytesAsync`; the plugin never writes an intermediate playback file. Local OS speech uses `Audio.SpeakAsync` directly. The host player may stage bytes in its own internal temp media store on some platforms.
- Local whisper.cpp runs through the host `Process` service; the OS shell writes the input WAV (and the transcript while the command runs) only to the plugin temp directory and removes it after each request. Local whisper is the only plugin-level temporary persistence; cloud transcription uploads bytes directly.

## Behavior notes

- In 2.6+, audio capture and playback use the host `Audio` service. The capture returns a complete WAV per stop; conversation turns trim leading/trailing silence in JavaScript. The output device cannot be chosen because the host player has no sink selector.
- Replies are queued per window and deduplicated across windows by the app-half contract, so a long answer does not overwrite itself. Starting a dictation cuts the queue and the current playback.
- A reply that becomes ready while the microphone is recording is kept in memory, never on disk, and read once the recording stops: it never covers the user or lands in the transcription.
- Reading is triggered by `session.text.ended` for each text block and ignores child (subagent) sessions (sessions with a `parentId`).
- Text cleanup and chunking live in `gui/lib/text.js`: Markdown/URLs are cleaned, inline code is kept, code blocks are skipped, and sentences are chunked at about 600 characters.
- Dictation does not stop on a pause: press the shortcut or the microphone again to stop and transcribe. A silent capture is reported differently from "no voice detected".
- In 2.6+, cloud output is played through the host player. If the provider answers with JSON or text instead of audio, the plugin reports a playable-audio error.
- Conversation ducking applies to cloud speech only and uses the host `Audio.SetVolume` method with a pause/resume fallback when live volume is unavailable; sustained voice still stops playback. The host capture API does not apply browser-style echo cancellation, noise suppression or automatic gain control, so a cough or speaker bleed can be detected more readily; headphones are recommended in conversation mode.
- Disable the whole plugin in **Settings > Extensions > Plugins**, or remove its entry from the config.
- Logs: OpenCode Desktop plugin console and `~/.local/share/opencode/log/opencode.log`.

## Cloud contract

The cloud path assumes the OpenAI `/audio/transcriptions` and `/audio/speech` contract. For a different format, change `transcribeCloud` in `gui/services/transcribe-cloud.js` and `speakCloud` in `gui/services/speech-cloud.js`.

## Limitations

- The 2.6+ GUI plugin API is experimental and may change between releases.
- OpenCode 2.6+ does not let plugins choose an output device yet, so playback uses the system default output; output-device selection is pending an upstream `Audio` API. Mid-playback ducking for cloud speech uses the host `Audio.SetVolume` method (contract 1.22, Desktop 2.6.4+) when available, otherwise it pauses and resumes the active clip; local OS voices (`SpeakAsync`) only support barge-in.
- The host `Audio.PlayBytesAsync` implementation stages bytes in its own temporary media file on macOS/Windows because Rune's player needs a file path; the plugin does not manage that file and has no API to stream the bytes without it.
- Local whisper.cpp still needs a temporary input WAV because the CLI takes a file path and the host `Process` stdin is text-only; eliminating that file would require a host temp-file or binary-stdin API.
- The host capture API returns one buffer per stop and caps a capture (120 s manual, 300 s conversation); the conversation loop restarts captures between turns.
- Local whisper.cpp requires an OS shell (`powershell.exe` or `/bin/sh`) and `base64` on POSIX because Psychoscript has no direct temp-file write API. Only the Windows path has been tested.
- Settings and API keys from legacy `0.1.1` are not migrated to the 2.6.4+ plugin; configure them again after upgrading.
- The same npm package version cannot load its GUI on both desktop generations: `0.1.x` is the frozen legacy Desktop 2.5.x line on `legacy-2.5`, and `0.2.x` is the Desktop 2.6.4+ line on `main`. Desktop 2.5.x users must pin `opencode-handsfree@0.1.x` or use the `legacy` dist-tag.
- Conversation mode on speakers can hear its own voice; use headphones to interrupt by speaking.
- Local voices depend on the OS: SAPI/`System.Speech` on Windows, `say` on macOS, `espeak-ng`/`spd-say` on Linux. Only the Windows path has been tested.

## License

MIT. See [LICENSE](./LICENSE).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md).
