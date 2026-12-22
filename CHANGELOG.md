# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

### Fixed

- An error of Gladys during a scheduled refresh (restart, too many requests) no
  longer stops the integration.

## [1.1.0] - 2026-12-11

### Added

- First version of the Level Lock integration, created from the Gladys JavaScript template.
- Level account sign-in (email or phone number, password) with two-factor authentication by email or text message; the session is kept in `/data`.
- One device per lock of the account: lock state (controllable through a Level Connect), door open/closed (Door Sense) and low battery, refreshed from the Level cloud at a configurable interval.
- Lock and unlock from Gladys with commands signed by the account key; an unconfirmed command is never resent.
- Transport badge per lock: cloud, unreachable when the Level Connect is offline, degraded without a Level Connect.
- Scene triggers: lock locked or unlocked (with how), lock jammed, lock battery low, Level Connect offline.
- Scene actions: lock or unlock a lock, check that every lock is locked.
- Dashboard widget "Level locks": state of every lock, open doors, low batteries, last activity, "Lock all" and "Refresh" buttons.
- Manifest, user documentation and messages in English, French, German and Spanish; cover image drawn for the integration.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The template's demo devices, weather example and their manifest entries, tests and documentation.

[Unreleased]: https://github.com/prohand/gladys-level-lock/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-level-lock/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-level-lock/releases/tag/v1.1.0
