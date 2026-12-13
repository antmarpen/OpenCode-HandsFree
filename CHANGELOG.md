# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Nothing yet.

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

[Unreleased]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/antmarpen/OpenCode-HandsFree/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/antmarpen/OpenCode-HandsFree/releases/tag/v0.1.0
