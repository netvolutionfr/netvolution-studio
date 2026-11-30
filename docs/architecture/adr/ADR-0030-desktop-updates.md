# ADR-0030 — Updates of the desktop application

**Status:** Accepted on 11/30/2026 (not implemented yet) · **Date:** 11/30/2026 · **Ref.:** CLAUDE §8, ADR-0015, ADR-0028, ADR-0029

## Context

The desktop application (ADR-0028) has no automatic update: each version is downloaded by hand from
the releases page. Since ADR-0029, it also bundles the dependencies of the exported sites (Astro,
sharp, libvips…) and an SSH client. A security fix in one of them, or in the Studio, only reaches
designers who think of downloading the new version. The dependency audits (`audit.yaml`) detect the
problems; without updates, the fixes stay on our side.

The hosted instance (ADR-0015) is not concerned: it is redeployed from the same tags.

## Decision

**The Tauri updater plugin (`tauri-plugin-updater`), driven by the shell, with updates signed by a
key of their own and published through the GitHub releases.**

- **Signed updates.** Each update archive is signed with a key specific to updates (Tauri's minisign
  format), distinct from the Apple certificate. The public key is in `tauri.conf.json`. The private key
  and its password are GitHub secrets (`TAURI_SIGNING_PRIVATE_KEY`, `…_PASSWORD`), with a copy kept
  offline: losing it means installed applications can no longer update, and must be reinstalled
  by hand once.
- **Source: the published releases.** `tauri-action` adds `latest.json` and the update archives to the
  release (`bundle.createUpdaterArtifacts`). The endpoint is
  `https://github.com/<repo>/releases/latest/download/latest.json`: a draft release is invisible there,
  so **publishing the release by hand stays the gate**, as today. HTTPS only.
- **Driven by the shell, no IPC to the page** (ADR-0028). At startup, at most once a day, the shell
  checks `latest.json`. If a newer version exists, it shows a native dialog
  (`tauri-plugin-dialog`, already present since ADR-0029 §5) with the version and its notes:
  **Install and restart** or **Later**. The download and the check of the signature happen before
  anything is replaced; a refused signature installs nothing.
- **Unsaved work.** The shell does not know whether the open project is saved. The dialog says to
  save first; the restart waits for the user's click, never forced. (Open point: asking the server
  whether a project has unsaved changes needs the page to tell it; to decide when implementing.)
- **Per platform.**
  - macOS: the `.app` is replaced (signed and notarized update archive).
  - Windows: the NSIS installer runs in passive mode. The installers are not signed yet (ADR-0028):
    the update works, SmartScreen may still warn.
  - Linux: only the AppImage updates itself. The `.deb` and `.rpm` belong to the package manager: for
    them, the dialog only links to the releases page.
- **Privacy.** A check is one HTTPS request to GitHub, which sees the IP address and the requested
  file; no identifier and no telemetry are sent. A preference to disable the check comes with the
  settings screen of the desktop application (none exists yet).

## Rejected alternatives

- **Status quo** (manual download): no new key nor code, but fixes do not reach the users, which is
  the problem this ADR addresses.
- **Notice only** (the application compares its version with the latest release and shows a link):
  simpler, no signing key, but the designer still downloads and installs by hand; kept as the
  behavior for `.deb` and `.rpm`.
- **Sparkle (macOS) / Squirrel (Windows):** one tool per platform, outside Tauri, for the same result.
- **Own update server:** more control (staged rollouts), but a service to host and secure; GitHub
  releases are enough at this scale.
- **Updating only the bundled export dependencies** (downloaded separately): would bring back a
  network dependency at build time (ADR-0029 §1) and a second update channel to secure.

## Consequences

- A new secret pair to create, back up offline and add to the repository secrets; the release
  workflow signs the update archives and uploads `latest.json`.
- Releases grow by the update archives (one per platform).
- Shell: the updater plugin and a check at startup, still without business logic.
- The user guide (getting started, appendix B) explains the update dialog; `docs/limitations.md`
  loses "No automatic update".
- First update path: a version without the updater cannot update itself. Users of v0.4.0 and earlier
  download the first version with the updater by hand; the following ones arrive by themselves.
