# Contributing

Thanks for taking the time to improve `opencode-handsfree`. This is a small plugin, so the bar is quality, not quantity: focused changes, small modules and clear behavior.

## Setup

```powershell
npm ci
npm run typecheck
npm run build
```

- `gui/` is the Psychoscript plugin for OpenCode Desktop 2.6+; it needs no build step. Run `npm run dev` to launch Desktop with `--plugin-dir gui --plugin-hot`, then edit its `.js` files directly: saving reloads the plugin in the open window. `OPENCODE_DESKTOP_BIN` overrides the executable if it is not on `PATH` or in the default Windows install folder.
- `npm run check:gui` checks the Psychoscript scripts, locale parity and `plugin.toml`; `npm run typecheck` includes `tsc --noEmit -p tsconfig.gui.json` with `checkJs` enabled against the 2.6.0 authoring declarations.
- `npm run watch` / `npm run build` rebuild the legacy Electron/Solid bundle `dist/gui-experimental.cjs` for OpenCode Desktop 2.5.x.
- Desktop reloads the GUI part after each rebuild/save. When you add or change **Ipc methods** in the legacy plugin, restart OpenCode Desktop so the main process registers the new contract.

## Definition of done

- `npm run typecheck` and `npm run build` pass.
- New user-facing strings are added to **both** `gui/locales/en.json` and `gui/locales/es.json` for 2.6+, and to **both** `src/gui/i18n/en.ts` and `src/gui/i18n/es.ts` for legacy changes.
- Behavior changes are described in the pull request, not just the diff.

There is no automated host test suite yet. Pure helpers in `gui/lib/` and their legacy counterparts (`src/gui/text.ts`, `src/gui/audio/wav.ts`, `src/gui/audio/meter.ts`, `src/gui/main/urls.ts`) are kept free of host APIs so tests can be added around them. The mock harness used during development exercises setup/render paths with stubbed host services.

## Code conventions

Read [`AGENTS.md`](./AGENTS.md). The short version:

- English for code, identifiers, comments, documentation, commit messages and file names.
- Factory functions over classes; one responsibility per module; host wiring only composes.
- Domain modules receive dependencies (`Secrets`, `Runner`, `Deliver`, `Speak`) instead of reaching into host context.
- Secrets go through the host `Secrets` service on 2.6+ and `safeStorage` on legacy 2.5.x; never write API keys to `opencode.json`, logs or stores in plain text.
- Psychoscript code in `gui/` uses CommonJS (`require` / `module.exports`), no Node or DOM APIs, pure helpers outside host boundaries, and the host services declared in `plugin.toml`.

## Commits

- Subject: capital first letter, short and specific. No `feat:` / `fix:` prefixes.
- Blank line, then a few bullets with the behavior and intent. Name a file only when the point is that specific.

## Pull requests

- One concern per pull request.
- Say what changed and how you verified it; UI changes deserve a screenshot.
- New features are welcome if they stay within the plugin's scope: voice in, voice out, and the hands-free loop.

## Releasing

The published package ships the Psychoscript plugin from `gui/` and the legacy 2.5.x bundle from `dist/`: `prepack` runs `npm run build` and `npm run check:gui`, and `files` includes both. Because `./gui-experimental` resolves to one target, the package published from this branch supports Desktop 2.6+; keep the 2.5.x line pinned to the legacy `0.1.1` release (or publish it from a separate legacy tag/tag name if it needs fixes).

1. Add the user-facing change to `[Unreleased]` in `CHANGELOG.md` in the pull request that makes it.
2. For a release, move those entries to a new `## [X.Y.Z] - YYYY-MM-DD` section and leave `[Unreleased]` empty.
3. Bump the version: `npm version patch --no-git-tag-version` (or `minor` / `major`).
4. Commit `Release X.Y.Z` and open a pull request; `main` requires one.
5. After the merge, tag the release on `main`:

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

6. Publish to npm: `npm publish` (the account asks for its one-time password).
7. The `Release notes` workflow creates or updates the GitHub release from the changelog section. To preview the notes locally, run `node scripts/release-notes.mjs <version> --output notes.md`.
8. Check that a clean install works with `opencode plugin add opencode-handsfree@<version>` before announcing it.

## Security

Do not paste API keys, tokens or personal paths in issues or pull requests. See [`SECURITY.md`](./SECURITY.md) for private reporting.
