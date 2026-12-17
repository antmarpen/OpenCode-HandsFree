# AGENTS.md

## Language

- All code, identifiers, comments, commit messages, documentation and file names are written in **English**.
- A chat reply may follow the language the user writes in; documentation and commit history stay English.

## What this project is

`opencode-handsfree` adds bidirectional voice to OpenCode Desktop:

- dictation: microphone -> speech-to-text model (local or cloud) -> composer;
- playback: assistant text -> TTS (local or cloud) -> speakers;
- per-session switches, persisted through the plugin stores;
- a settings page under Settings > Voice.

It supports two desktop generations from one repository:

- **OpenCode Desktop 2.6+**: Psychoscript plugin in `gui/` (`plugin.toml`, `init.js` window half, `app.js` app half, plain CommonJS JavaScript, host services only). The root `package.json` exports `./gui-experimental` to `gui/plugin.toml`.
- **OpenCode Desktop 2.5.x**: legacy Electron/Solid GUI under `src/gui/`, built by Vite to `dist/gui-experimental.cjs`. It is kept for the `0.1.1` line and uses the `@opencode/plugin` 2.5.1 SDK. A single npm package version cannot expose both GUI formats because `./gui-experimental` has one target.

## Commands

```powershell
npm install
npm run dev         # launch Desktop 2.6+ with gui/ and --plugin-hot (live reload on save)
npm run typecheck   # legacy tsc + gui checkJs + GUI syntax/locale checks
npm run check:gui   # Psychoscript script syntax, locale parity, manifest sanity
npm run build       # vite build -> dist/gui-experimental.cjs (legacy 2.5.x)
npm run watch       # rebuild the legacy GUI bundle on change
```

Definition of done for any change: `npm run typecheck` and `npm run build` both pass. The Psychoscript plugin in `gui/` needs no build; load it with `npm run dev` (or `opencode-desktop --plugin-dir gui --plugin-hot`) on 2.6+.

## Commits

- Subject: capital first letter, short and specific. No `feat:`/`fix:` prefixes or similar tags.
- Then a blank line and a few bullets with the relevant changes.
- Describe behavior and intent, not a file-by-file or line-by-line log. Name a file only when the point is that specific.
- Only the points that matter: if the commit message needs every change listed, the commit is doing too much.

## Architecture rules

- **Quality over features.** Prefer clear, small, single-purpose modules over clever or dense code.
- **No monoliths.** A file with more than one responsibility must be split. Host wiring (`setup`, `main`, `init.js`, `app.js`) only composes modules; it does not implement behavior.
- **Factory functions over classes.** Export `createX(...)` functions. Use a class only when it owns identity and state that a closure cannot express.
- **Pure helpers stay pure.** Text cleanup, chunking, WAV slicing, base64/multipart, URL and settings defaults logic must not touch host APIs. Keep them in their own modules so they can be reasoned about (and tested) in isolation.
- **Dependency direction.** `init.js` and `window.tsx` depend on domain modules, never the other way around. Psychoscript services receive the runtime façade (`rt`, with host services and stores) or explicit parameters instead of reaching into the plugin context.
- **One i18n source per plugin.** Every user-facing string comes from `I18n.T(...)` in `gui/` (catalogs in `gui/locales/en.json` and `es.json`) or `ctx.t(...)` in the legacy GUI (`src/gui/i18n/en.ts` and `es.ts`). Update both languages in the same change. English is the fallback; Spanish must be complete.
- **Secrets never leave the OS keychain.** On 2.6+ API keys go through the host `Secrets` service; on legacy they go through `safeStorage`. Never write them to `opencode.json`, logs, or plugin stores in plain text.
- **Psychoscript is CommonJS and host-only.** `gui/` uses `require`/`module.exports`, no ESM syntax, no Node/DOM/Electron APIs, no `fetch`; use host services (`Audio`, `Process`, `Http`, `Secrets`, `Store`, `Server`, `Toast`, `I18n`, `Popover`, `Layout`, `System`, `App`). Declare every privileged capability in `gui/plugin.toml` (currently `microphone`, `network`, `process`, `secrets`, `server-write`).
- **No process-specific work at module scope (legacy).** Imports of `electron`, Node built-ins and DOM-only modules in `src/gui/` must be inert until a function runs.

## Window / main split

Legacy `./gui-experimental` (Desktop 2.5.x) is evaluated in both the Electron main process and every window:

- `src/gui.tsx` exports `Plugin.define({ ...definition, setup, main })`.
- `setup` runs in each window: registries (commands, pill, settings page), DOM/microphone access, composer writes.
- `main` runs once in Electron main: child processes, `fetch` with API keys, audio playback, `safeStorage`, temp files.

Psychoscript `gui/` (Desktop 2.6+) has two halves:

- `gui/init.js` (`plugin.defineWindow`) runs once per window: UI contributions, audio capture/playback, dictation, conversation loop, settings page and speech.
- `gui/app.js` (`plugin.defineApp`) runs once per process: cross-window reply deduplication through the `Contracts` API.
- No DOM, Node or Electron APIs exist there. The host owns the composer pill capsule, settings controls and player.

## File map

```
gui/plugin.toml               Psychoscript plugin manifest (Desktop 2.6+): id, entry, app, capabilities.
gui/init.js                   Psychoscript window half composition.
gui/app.js                    Psychoscript app half: cross-window reply claim coordinator.
gui/lib/                      Pure helpers: text, wav, base64, multipart, urls, errors, settings, flags, status, runtime.
gui/services/                 Psychoscript services: secrets, credentials, providers, models, transcription, speech, delivery, dictation, conversation.
gui/window/                   Psychoscript UI: commands, header, pills, replies, reply queue, settings page/view/controls.
gui/locales/                  English and Spanish JSON catalogs for Psychoscript.
gui/icons/                    Plugin SVG icons.
src/index.ts                  Shared server half: plugin id and the credential RPC.
src/rpc.ts                    RPC contract for OpenCode provider credentials.
src/gui.tsx                   GUI entry: composes setup and main.
src/gui/definition.ts         Stores and i18n declarations.
src/gui/i18n/                 English and Spanish catalogs.
src/gui/contract.ts           Typed Ipc between window and main.
src/gui/context.ts            Shared window context type.
src/gui/flags.ts              Per-session switches.
src/gui/status.ts             Whether each direction is configured.
src/gui/components/search-select.tsx  Searchable dialog picker for model and voice lists.
src/gui/text.ts               Markdown cleanup and sentence chunking.
src/gui/audio/wav.ts          Pure WAV encoding, resampling and base64.
src/gui/audio/meter.ts        Pure RMS mapping, level smoothing and the wave mask.
src/gui/audio/devices.ts      Microphone enumeration for the input device picker.
src/gui/recorder.ts           Microphone capture built on the audio helpers.
src/gui/window.tsx            Thin composition of the window modules.
src/gui/window/               Dictation, conversation, delivery, speech, player, replies, reply queue, commands, pill, Escape, stop pill, header control, header icons, switch popover, settings page.
src/gui/settings.tsx          Settings page composition, with the tab switch.
src/gui/settings-route.ts     Settings tab id shared by the header and the page.
src/gui/settings/tabs.tsx     Pill tabs at the top of the settings page.
src/gui/settings/conversation-section.tsx  Experimental conversation settings.
src/gui/settings/rows.tsx     Reusable settings row components.
src/gui/settings/provider-row.tsx    OpenCode provider selector.
src/gui/settings/providers.ts        Providers OpenCode has connected, with their base URLs.
src/gui/settings/suggestion-row.tsx  Text field that becomes a select after loading models or voices.
src/gui/main.ts               Thin composition of the main modules.
src/gui/main/                 Secrets, credentials, process runner, transcription, speech, models, voices, temp files.
```

## Plugin API notes

- The GUI plugin API is experimental (`./gui-experimental`) and may change between releases.
- The GUI bundle must be one prebuilt CommonJS file. Only the modules the app provides may remain external: `effect`, `@opencode/plugin/gui`, `@opencode/plugin/gui/main`, `@opencode/plugin/rpc`, `@opencode/schema/rpc`, `@opencode/client`, `@opencode/client/effect`, `solid-js` and its submodules, `@opencode/client/solid`, plus `electron` and Node built-ins. Everything else is bundled.
- Desktop loads GUI parts from plugins in the **global** `opencode.json(c)`.
- `@opencode/plugin`, `effect` and `solid-js` are provided by the host at runtime, and the OpenCode loader refuses a plugin's own copy. They stay in `devDependencies` (for typecheck and the build) and as optional peers, never in `dependencies`: shipping them drags OpenCode's whole npm toolchain into every install.
- Read session state where it is used (reactive getters); never capture a session object once in `setup`.
