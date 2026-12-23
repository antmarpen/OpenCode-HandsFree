# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.2] - 2026-12-23

### Fixed

- Windows local dictation no longer aborts when whisper.cpp writes CPU backend diagnostics to stderr; the process exit code still reports failures, and UTF-8 output keeps non-Latin transcripts such as Russian intact.
- Long conversation turns no longer stop or lose their audio when the host's cooperative watchdog aborts a run that stays busy past 250 ms: WAV peak scanning and local-transcription base64 encoding now yield to the host in slices, and the listening orb draws a smaller buffer at a lighter frame rate.
- Cloud reply ducking now falls back to pausing and resuming the active clip when the host does not expose `Audio.SetVolume` or the call fails, so the initial duck and barge-in keep working instead of throwing from the conversation loop.

## [0.3.1] - 2026-12-19

### Fixed

- New-chat voice controls now render in the window overlay and mirror Desktop's draft composer position, so waveforms and dragging stay smooth while remaining centered above the composer.

## [0.3.0] - 2026-12-19

### Added

- Optional cloud speech speed setting in Settings > Output. When set, requests include `speed` in the OpenAI-compatible `/audio/speech` body (clamped to 0.25–4); leaving it empty uses the provider default and local rate stays independent.
- Local rate and cloud speed settings use a slider alongside an editable numeric field, with values clamped to 0.25–4 and rounded to two decimals.
- Cloud replies now prefetch the next speech chunk while the current chunk plays, removing most synthesis dead air between long chunks while keeping stop, barge-in and error handling intact.

### Fixed

- The new cloud speed editor is appended after existing settings editors so hot reloads keep each host field bound to its setting.
- Settings notifications now read the saved snapshot instead of a transient payload, so switching back to cloud after choosing a provider keeps the selected engine and model.

## [0.2.2] - 2026-12-19

### Added

- Secondary control color setting and a live recording-pill preview in Settings > Experimental > Appearance, so icons, waveform, orb highlights and processing bars stay legible on light primary colors.
- New chats support voice input, review insertion, auto-send and conversation mode using the new-chat settings defaults. Auto-send creates the session and closes the original empty draft once the new tab opens; conversation mode continues in the created session.

### Fixed

- Floating control icons, waveform, processing bars, hover cancel control and conversation orb highlights now use the configured secondary color instead of hardcoded white.
- Opening a new chat while another chat is listening leaves the new chat ready to start, and each draft keeps its own listening state even in the same project.
- Floating control waveforms and dragging stay smooth in new chats, with shared placement above the composer and coalesced repaints.

## [0.2.1] - 2026-12-19

### Changed

- Requires OpenCode Desktop 2.6.4+ and targets plugin contract `1.22`, with authoring declarations from `@opencode/plugin` 2.6.4.
- Cloud speech ducking now uses `Audio.SetVolume` exclusively (`0.3` while the user talks, back to `1` after silence), removing the temporary `Pause`/`Resume` fallback.
- The floating voice control now mounts in the contract `1.22` `composer.before` slot above the composer, so it stays centered in the chat column regardless of the navigation sidebar or side panel width.
- Updated installation and behavior documentation for the published `0.2.0` release lines and the `legacy` npm tag.

### Fixed

- Plugin manifest version now matches the package release (`0.2.1` instead of `0.1.1`).

### Removed

- Removed the legacy Electron/Solid GUI, Vite build, Electron/Solid dev dependencies and `dist/` package contents from `main`; Desktop 2.5.x remains on the frozen `0.1.1` line (`legacy-2.5` branch, npm `legacy` tag).

## [0.2.0] - 2026-12-17

### Added

- Psychoscript GUI plugin for OpenCode Desktop 2.6+: `plugin.toml`, window half, app-half reply coordinator, settings page, header popover, composer pills, conversation mode, cloud/local transcription and speech, host keychain secrets and capability declarations.
- Cloud speech defaults to `mp3` instead of `wav`; playback hands received bytes straight to the host player without plugin-side temporary files, and output-device selection is documented as pending an upstream `Audio` API.
- Filesystem-free local whisper.cpp path through the host `Process` service and a temporary-file shell wrapper.
- GUI syntax, locale parity and manifest checks in `npm run typecheck`.

### Changed

- Package export `./gui-experimental` now points to `gui/plugin.toml` for Desktop 2.6+; OpenCode Desktop 2.5.x remains on the legacy `0.1.1` Electron/Solid build.
- `@opencode/plugin` is pinned to 2.5.1 for the legacy build, with 2.6.0 authoring declarations installed under an alias.
- Output device selection is not available on 2.6+ yet.
- Conversation replies duck while the user speaks until the first sound ends, then restore after a short silence; sustained speech still barges in and stops playback. Cloud speech uses `Audio.SetVolume` when the host exposes it and temporarily pauses/resumes the clip otherwise.
- Release lines are split: `0.2.x` targets OpenCode Desktop 2.6+ and `0.1.x` remains the maintenance line for Desktop 2.5.x, documented in the READMEs with the `latest` and `legacy` npm tags.

### Internal

- Added `CHANGELOG.md`, a release-notes workflow triggered by tags, and a pull request changelog checklist.

## [0.1.1] - 2026-12-13

### Added

- Replies that become ready while the user is talking wait in memory and are read when the turn closes.

### Changed

- Conversation mode pauses when switching chats and resumes when returning to the chat.
- Reading a reply continues while changing chats; only an explicit stop or leaving the mode cuts it.
- The package ships no runtime dependencies: `@opencode/plugin`, `effect` and `solid-js` are optional peers provided by OpenCode.
- Built and typechecked against `@opencode/plugin` 2.5.1.
- README install examples pin `0.1.1`.

### Fixed

- Switching chats no longer cancels conversation mode or cuts an ongoing reply.
- Duplicate voice waveforms in the composer pill.
- A reply ducked while the user talks gets its volume back when the loop pauses or the window loses focus.

### Security

- Added a security workflow that audits the empty production tree, scans for committed secrets, reviews vulnerable additions and runs CodeQL.

## [0.1.0] - 2026-11-21

### Added

- Dictation with local whisper.cpp or OpenAI-compatible speech-to-text providers.
- Spoken replies with OS voices (SAPI, `say`, `espeak-ng`) or cloud TTS.
- Per-chat input and output switches, persisted per session.
- Settings > Voice page.
- Experimental conversation mode with silence-based turn closing and barge-in.

[Unreleased]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/antmarpen/OpenCode-HandsFree/releases/tag/v0.1.0
