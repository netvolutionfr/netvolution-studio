# ADR-0029 — Publishing: offline build, SFTP, secrets in the system keychain

**Status:** Accepted on 11/29/2026 · **Date:** 11/29/2026 · **Ref.:** CLAUDE §3, §6, §8, ADR-0014, ADR-0015, ADR-0028 · **Specification:** [06-publishing.md](../../specifications/06-publishing.md)

## Context

Designers want to put the site online from the Studio. Two things stand in the way in the desktop
application (ADR-0028):

- the static build runs `npm ci` then `npm run build`: it needs npm, which is not bundled, and the
  network;
- sending the site to a host needs a protocol client and credentials, which the Studio has never
  stored.

## Decision

### 1. Static build: bundled dependencies

`desktop/stage.ts` installs the dependencies of `packages/export-astro/template/package-lock.json`
into the staged application, for the platform of the installer. The server links them into the
export folder and runs Astro with its own Node (`process.execPath`). The build works offline and with
exactly the versions of the lock (checked by a test). Without these dependencies (repository, Docker),
the server keeps `npm ci`.

### 2. Secrets: the system keychain, through the desktop shell

Node has no access to the system keychains without a native module. The shell (Rust) uses the
`keyring` crate: Keychain on macOS, Credential Manager on Windows, Secret Service on Linux. The
server asks the shell over a private channel: the pipes of the child process (`stdin`/`stdout`,
line-delimited JSON, `get` / `set` / `delete` of one secret by id; the server's logs go to `stderr`).
The page, the network and the other processes have no access to this channel.

The Rust code stays limited to this access, without business logic (ADR-0028). The server only enables
publishing when the channel is present, so only in the desktop application. Without a keychain
(Linux without Secret Service), publishing is unavailable: no plain-text fallback.

### 3. SFTP: the `ssh2` dependency

`ssh2` (MIT): SSH2 client and SFTP in JavaScript, without required native compilation (its optional
native crypto binding is not built: npm does not run its install script), maintained for years, used
by most Node SFTP tools. It is used directly, without a wrapper library. It is a CommonJS module:
imported through its default export, as Node's ES modules see it. The server's host
key is checked against the fingerprint the user accepted (first connection) and saved with the target.

### 4. Desktop application only

The hosted instance does not publish: a shared server would open outbound connections to addresses
entered by its users (risk of reaching its internal network) and hold the secrets of several people.

### 5. Files saved where the user chooses

Downloading a file in the webview gives no feedback and writes to the Downloads folder. In the
desktop application, the server asks the shell, over the same channel, for the system dialogs
(`tauri-plugin-dialog`: *Save as*, *Open* for an SFTP key file) and to show a saved file
(`tauri-plugin-opener`). The server writes only to the path returned by the dialog, under a temporary
name then renamed, and only shows files it saved. The page still gets no IPC: opening these plugins to
it would also expose them to the page that shows the users' sites in the canvas.

## Rejected alternatives

- **npm bundled, dependencies downloaded on the first build and then cached:** about 10 MB instead of
  about 150 MB, but the first build needs the network and the registry, and versions depend on what
  is downloaded.
- **Secrets in a file of the data folder (`0600`), possibly encrypted:** no Rust code, but the file is
  readable by any program running as the user, and an encryption key stored next to it protects
  nothing.
- **Native keychain module for Node (`keytar` and successors):** a native module to compile per
  platform; `keytar` is archived.
- **System `sftp` command:** no non-interactive password authentication, uneven on Windows.
- **FTP / FTPS:** credentials in clear (FTP), or certificates rarely valid at shared hosts (FTPS), two
  connections, passive mode and firewalls. Deferred until a real need.
- **Netlify and Vercel APIs:** Netlify's manual deploy accepts the ZIP of the static build; the APIs
  are deferred (specification §8).

## Consequences

- Installers grow by the build dependencies (about 150 MB before compression, to trim and measure).
- New dependencies: `ssh2` (server), `keyring`, `tauri-plugin-dialog` and `tauri-plugin-opener` (shell). Their licenses and patches are monitored
  as the others are.
- The shell launches Node with piped `stdin`/`stdout`; the server's logs move to `stderr` in the
  desktop application.
- Targets saved in a project carry no secret; on another machine, secrets are entered again.
- Tests use a keychain in memory and an SFTP server of the tests, in process (`ssh2`'s server): no container needed. The stdio channel was checked against the real server with a fake keychain answering on its pipes; the real keychains are checked by hand.
