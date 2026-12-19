# Contributing

Thanks for taking the time to improve `opencode-handsfree`. This is a small plugin, so the bar is quality, not quantity: focused changes, small modules and clear behavior.

## Setup

```powershell
npm ci
npm run typecheck
```

- `gui/` is the Psychoscript plugin for OpenCode Desktop 2.6.4+; it needs no build step. Run `npm run dev` to launch Desktop with `--plugin-dir gui --plugin-hot`, then edit its `.js` files directly: saving reloads the plugin in the open window. `OPENCODE_DESKTOP_BIN` overrides the executable if it is not on `PATH` or in the default Windows install folder.
- `npm run check:gui` checks the Psychoscript scripts, locale parity and `plugin.toml`; `npm run typecheck` includes `tsc --noEmit -p tsconfig.gui.json` with `checkJs` enabled against the 2.6.4 authoring declarations.
- `main` only contains the OpenCode Desktop 2.6.4+ plugin and its server half. Legacy Electron/Solid development lives on the `legacy-2.5` branch.

## Definition of done

- `npm run typecheck` passes.
- New user-facing strings are added to **both** `gui/locales/en.json` and `gui/locales/es.json`.
- Behavior changes are described in the pull request, not just the diff.

There is no automated host test suite yet. Pure helpers in `gui/lib/` are kept free of host APIs so they can be reasoned about (and tested) in isolation. The mock harness used during development exercises setup/render paths with stubbed host services.

## Code conventions

Read [`AGENTS.md`](./AGENTS.md). The short version:

- English for code, identifiers, comments, documentation, commit messages and file names.
- Factory functions over classes; one responsibility per module; host wiring only composes.
- Domain modules receive dependencies (`Secrets`, `Runner`, `Deliver`, `Speak`) instead of reaching into host context.
- Secrets go through the host `Secrets` service; never write API keys to `opencode.json`, logs or stores in plain text.
- Psychoscript code in `gui/` uses CommonJS (`require` / `module.exports`), no Node or DOM APIs, pure helpers outside host boundaries, and the host services declared in `plugin.toml`.

## Commits

- Subject: capital first letter, short and specific. No `feat:` / `fix:` prefixes.
- Blank line, then a few bullets with the behavior and intent. Name a file only when the point is that specific.

## Pull requests

- One concern per pull request.
- Reference the related issue in the pull request description (for example `Closes #15`) so the work stays linked to the issue.
- Say what changed and how you verified it; UI changes deserve a screenshot.
- New features are welcome if they stay within the plugin's scope: voice in, voice out, and the hands-free loop.
- `main` is protected production. Start `feature/...`, `fix/...` or `chore/...` branches from the active `release/<version>` branch and target that release branch with the pull request. Never target `main` directly or push to it.
- When a release is ready, merge its `release/<version>` branch into `main` through a pull request.

## Releasing

The package has two release lines, but only the 2.6.4+ line is developed on `main`:

- **`0.2.x` — Desktop 2.6.4+ (`main` production, npm `latest`):** ships the Psychoscript plugin from `gui/` and the server half in `src/`; `prepack` verifies the plugin with `npm run check:gui`. There is no build step.
- **`0.1.x` — Desktop 2.5.x (`legacy-2.5`, npm `legacy`):** frozen legacy Electron/Solid GUI at `0.1.1`. This branch receives compatibility fixes only and is not part of `main`.

Publish the 2.6+ line as `0.2.x` (the first release was `0.2.0`); never publish a 2.6+ build under `0.1.x`. Keep the `legacy` dist-tag on the latest `0.1.x` release so Desktop 2.5.x has a stable install target:

```sh
npm dist-tag add opencode-handsfree@0.1.1 legacy
```

1. Create or update `release/<version>` from the current production branch (for example `release/0.2.2`).
2. Create each change on a `feature/...`, `fix/...` or `chore/...` branch from that release branch. Add the user-facing change to `[Unreleased]` in `CHANGELOG.md` and open the pull request against `release/<version>`.
3. When the release is ready, on `release/<version>` move the `[Unreleased]` entries to a new `## [X.Y.Z] - YYYY-MM-DD` section and leave `[Unreleased]` empty.
4. Bump the version: `npm version patch --no-git-tag-version` (or `minor` / `major`), and update `gui/plugin.toml` to the same version.
5. Commit `Release X.Y.Z` on the release branch, push it and open a pull request from `release/<version>` against `main`.
6. After the merge, tag the release on `main`:

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

7. Publish to npm from `main`: `npm publish` (`latest`). The account asks for its one-time password.
8. The `Release notes` workflow creates or updates the GitHub release from the changelog section. To preview the notes locally, run `node scripts/release-notes.mjs <version> --output notes.md`.
9. Check that clean installs work before announcing: `opencode plugin add opencode-handsfree@<version>` for 2.6.4+ and `opencode plugin add opencode-handsfree@legacy` (or `@0.1.x`) for 2.5.x.

## Security

Do not paste API keys, tokens or personal paths in issues or pull requests. See [`SECURITY.md`](./SECURITY.md) for private reporting.
