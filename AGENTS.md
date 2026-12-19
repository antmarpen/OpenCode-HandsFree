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

`main` supports **OpenCode Desktop 2.6.4+** (plugin contract `1.22`) only. It contains a Psychoscript plugin in `gui/` (`plugin.toml`, `init.js` window half, `app.js` app half, plain CommonJS JavaScript, host services only) and the small TypeScript server half in `src/` for provider credentials.

The legacy Electron/Solid GUI for OpenCode Desktop 2.5.x is not part of `main`. It is frozen at `0.1.1` on the `legacy-2.5` branch and published under the `legacy` npm dist-tag. Do not reintroduce legacy code or build tooling here.

## Branching and releases

- `main` is protected production. It only receives merges from a tested `release/<version>` branch through a pull request, followed by a `v<version>` tag, GitHub release notes and npm publication.
- `release/<version>` (for example `release/0.2.2`) accumulates the changes for one version.
- Feature, fix and chore branches (`feature/...`, `fix/...`, `chore/...`) start from the active `release/<version>` branch and open their pull request against that release branch, never directly against `main`.
- Always reference the related issue in the pull request description (for example `Closes #15`) so the change stays linked to the issue.
- When the release branch is ready, update the version and changelog there, open a pull request to `main`, and merge it after checks pass. Tag on `main`, publish to npm and let the release notes workflow create the GitHub release.
- Never commit directly to `main`; only release metadata or conflict resolution may be committed to the release branch outside a focused pull request.

## Commands

```powershell
npm install
npm run dev         # launch Desktop 2.6.4+ with gui/ and --plugin-hot (live reload on save)
npm run typecheck   # server tsc + gui checkJs + GUI syntax/locale checks
npm run check:gui   # Psychoscript script syntax, locale parity, manifest sanity
```

Definition of done for any change: `npm run typecheck` passes. The Psychoscript plugin in `gui/` needs no build; load it with `npm run dev` (or `opencode-desktop --plugin-dir gui --plugin-hot`) on Desktop 2.6.4+.

## Commits

- Subject: capital first letter, short and specific. No `feat:`/`fix:` prefixes or similar tags.
- Then a blank line and a few bullets with the relevant changes.
- Describe behavior and intent, not a file-by-file or line-by-line log. Name a file only when the point is that specific.
- Only the points that matter: if the commit message needs every change listed, the commit is doing too much.

## Architecture rules

- **Quality over features.** Prefer clear, small, single-purpose modules over clever or dense code.
- **No monoliths.** A file with more than one responsibility must be split. Host wiring (`setup`, `init.js`, `app.js`) only composes modules; it does not implement behavior.
- **Factory functions over classes.** Export `createX(...)` functions. Use a class only when it owns identity and state that a closure cannot express.
- **Pure helpers stay pure.** Text cleanup, chunking, WAV slicing, base64/multipart, URL and settings defaults logic must not touch host APIs. Keep them in their own modules so they can be reasoned about (and tested) in isolation.
- **Dependency direction.** `gui/init.js` and `gui/window/` depend on domain modules, never the other way around. Psychoscript services receive the runtime façade (`rt`, with host services and stores) or explicit parameters instead of reaching into the plugin context.
- **One i18n source per plugin.** Every user-facing string comes from `I18n.T(...)` in `gui/` (catalogs in `gui/locales/en.json` and `es.json`). Update both languages in the same change. English is the fallback; Spanish must be complete.
- **Secrets never leave the OS keychain.** API keys go through the host `Secrets` service. Never write them to `opencode.json`, logs, or plugin stores in plain text.
- **Psychoscript is CommonJS and host-only.** `gui/` uses `require`/`module.exports`, no ESM syntax, no Node/DOM/Electron APIs, no `fetch`; use host services (`Audio`, `Process`, `Http`, `Secrets`, `Store`, `Server`, `Toast`, `I18n`, `Popover`, `Layout`, `System`, `App`). Declare every privileged capability in `gui/plugin.toml` (currently `microphone`, `network`, `process`, `secrets`, `server-write`).

## Window / app split

The Psychoscript plugin has two halves:

- `gui/init.js` (`plugin.defineWindow`) runs once per window: UI contributions, audio capture/playback, dictation, conversation loop, settings page and speech.
- `gui/app.js` (`plugin.defineApp`) runs once per process: cross-window reply deduplication through the `Contracts` API.
- No DOM, Node or Electron APIs exist there. The host owns the composer pill capsule, settings controls and player.

The server half (`src/index.ts`, `src/rpc.ts`) defines the plugin id and the credential RPC used by the window half to reuse OpenCode provider credentials.

## File map

```
gui/plugin.toml               Psychoscript plugin manifest (Desktop 2.6.4+): id, entry, app, capabilities.
gui/init.js                   Psychoscript window half composition.
gui/app.js                    Psychoscript app half: cross-window reply claim coordinator.
gui/lib/                      Pure helpers: text, wav, base64, multipart, urls, errors, settings, flags, status, runtime.
gui/services/                 Psychoscript services: secrets, credentials, providers, models, transcription, speech, delivery, dictation, conversation.
gui/window/                   Psychoscript UI: commands, header, pills, replies, reply queue, settings page/view/controls.
gui/locales/                  English and Spanish JSON catalogs for Psychoscript.
gui/icons/                    Plugin SVG icons.
src/index.ts                  Server half: plugin id and the credential RPC.
src/rpc.ts                    RPC contract for OpenCode provider credentials.
```

## Plugin API notes

- The GUI plugin API (`./gui-experimental`) is experimental and may change between releases.
- The package export `./gui-experimental` points to `gui/plugin.toml` for Desktop 2.6.4+; the package has no runtime dependencies.
- `@opencode/plugin`, `effect` and `solid-js` are provided by the host at runtime, and the OpenCode loader refuses a plugin's own copy. `@opencode/plugin` stays in `devDependencies` (for typecheck) and as an optional peer, never in `dependencies`: shipping it drags OpenCode's whole npm toolchain into every install.
- Desktop loads GUI parts from plugins in the **global** `opencode.json(c)`.
- Read session state where it is used (reactive getters); never capture a session object once in `setup`.
