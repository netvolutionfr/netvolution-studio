# Evolution — Publishing

**Document:** `docs/specifications/06-publishing.md`
**Version:** 1.0
**Depends on:** `02-site-builder.md` (SB-10 static build, SB-11 checks), ADR-0014 (keys on the server side), ADR-0028
**Decision:** [ADR-0029](../architecture/adr/ADR-0029-publishing.md) (accepted) · **Batches PU-A and PU-B delivered**

## 1. Starting point

- The export writes the Astro sources. With `build`, the server runs `npm ci` then `npm run build` in them and copies `dist/` next to them (`apps/studio/dev-server/api.ts`, `POST /api/projects/:id/export`).
- In the desktop application (ADR-0028), only Node is bundled: the static build needs **npm installed and a network connection** (`docs/limitations.md`). The Astro sources export works without them.
- The result is downloaded as a `.tar.gz`; there is no ZIP, and nothing sends the site to a host. The designer has to use a separate SFTP client or a host's command-line tool.
- The export writes the redirects for each kind of server (`redirects/_redirects`, `.htaccess`, `nginx.conf`), but only next to the sources: the README asks to copy them into `dist/` by hand.

## 2. Principle

**Publishing = the static build of the export, sent to a destination.** The Studio publishes the same files as the static build that can be downloaded: no host receives anything else, and the exported site keeps no dependency on Netvolution or on the chosen host (CLAUDE §1, §6).

- **Always a human action.** Publishing goes online: it starts only from an explicit click, with a summary of the target. Neither the AI assistant nor a batch of commands can publish (CLAUDE §8).
- **The checks first.** The pre-export checks (SB-11) block publishing on errors, as they block the export.
- **Secrets in the system keychain only** (ADR-0029). Passwords and key passphrases are never written into the site, the project, the project archive (SB-12), an export, a log or an API response.
- **Desktop application only.** The hosted instance (ADR-0015) keeps the export and the downloads, without publishing: a shared server would open connections to addresses entered by its users and hold the secrets of several people.

## 3. Phases

| Phase | Batch | Content | Order |
|---|---|---|---|
| 1 | PU-A | Static build inside the application, offline; ZIP download | First; prerequisite of PU-B |
| 2 | PU-B | Publishing by SFTP to any host | After PU-A |

**Netlify** needs no integration: its manual deploy (Netlify Drop, and the drop zone of a site's *Deploys* page for updates) accepts a ZIP of the static site. The user guide explains it with the ZIP of PU-A. Publishing through the Netlify or Vercel API is deferred (§8).

## 4. Scope

### PU-01 — Static build without Node or npm on the machine

The build runs entirely in the application, offline.

- **The export's dependencies are bundled.** The packages of `packages/export-astro/template/package-lock.json` are installed when the application is staged (`desktop/stage.ts`), for the platform of the installer (sharp and the bundlers have native binaries per system; each installer is built on its own system in CI).
- **The build uses the bundled Node.** The server runs Astro's command with its own Node (`process.execPath`), not `npm`: no shell, no network, no `npm` in the `PATH`. The dependencies are linked into the export folder; the sources written for the user stay unchanged (`package.json` and lock pinned, README).
- **The same versions** as the lock: the staging installs them with `npm ci`, which fails if the lock and `package.json` disagree.
- **Progress and cancellation.** The build leaves the HTTP request: it becomes a job (`queued`, `building`, `done`, `failed`, `cancelled`), followed by the interface, with its last log lines on failure. One build per project at a time.
- **Repository and hosted instance:** unchanged behavior (`npm ci`) when the bundled dependencies are absent.
- **Size:** 145 MB more before compression (measured on the staged application, macOS); not trimmed yet.

### PU-02 — Server files in the static build

- The redirects files are written in `public/`, so the build copies them into the static site: `_redirects` (Netlify, Cloudflare Pages) and `.htaccess` (Apache), which also declares the 404 page (`ErrorDocument`), even without redirects. Servers that do not read them ignore them; `nginx.conf` stays with the sources in `redirects/` (it is not served).
- The export's README and `redirects/README.md` are updated (no more copy by hand).

### PU-03 — ZIP of the static site

- The static build is offered as a **ZIP**, with `index.html` at the root of the archive (what Netlify Drop and hosting panels expect). The `.tar.gz` stays for the Astro sources.
- **Desktop application:** the ZIP (and the sources) are saved with the system's *Save as* dialog, where the user chooses, then **Show in folder** reveals the file (ADR-0029 §5). The web version downloads them.
- Paths inside the archive are relative, without `..`; the archive is written in the exports folder only (CLAUDE §8).
- Written with `node:zlib` (deflate), without a dependency, unless the ADR's review shows a real need.

### PU-04 — Publishing targets

- A project has zero or more **SFTP targets** (a target = a name and its settings, PU-05). The non-secret settings are saved with the project (`project.json`); the secret is in the keychain, under an id of the target.
- Targets are saved in `publish.json` in the project folder. The project archive and site templates leave them out (a server address and an account are not shared with a template). A copy of the project folder or a duplicated project carries them **without their secrets**: the secret is entered again.
- The interface never receives a secret back: it only sees "secret saved", and can replace or delete it. Deleting a target or a project deletes its secrets from the keychain.
- Without a keychain available (Linux without Secret Service), publishing explains why and stays unavailable: no fallback in plain text.

### PU-05 — SFTP target

| Setting | Role |
|---|---|
| `host`, `port` | Server (22 by default). Host name or IP; no URL |
| `username` | Account |
| `auth` | `password` or `key` (private key file in OpenSSH format, optional passphrase) |
| `remotePath` | Folder that receives the site (`www/`, `public_html/`…), absolute or relative to the account's home |
| `hostKey` | Fingerprint (SHA-256) of the server's key, accepted by the user |

- **Private key.** The key file stays where the user keeps it (its path is a setting); only its passphrase goes into the keychain. The path is checked (a readable regular file) and never served.
- **Server identity.** On the first connection, the Studio shows the fingerprint of the server's key and asks the user to accept it (as `ssh` does); it is saved with the target. If it changes later, publishing stops with an explicit warning and nothing is sent.
- **Test connection** button: connects, checks that `remotePath` exists and is writable, then disconnects, without sending anything.
- **Sending.** Files are uploaded under a temporary name, then renamed, so that a visitor never gets a half-written file (a transfer cut midway can leave a `*.ns-tmp-*` file, never served under the page's name). Only new or modified files are sent, compared with the manifest of the previous publishing (`.ns-publish.json` in `remotePath`: path, size, SHA-256).
- **Deletions.** Files that are no longer in the site are **not** deleted by default. An option, with a confirmation that lists them, deletes them, only among the files listed in the manifest: the Studio never deletes a file it did not publish (other sites, the host's files, statistics).
- **Paths.** Every remote path is built under `remotePath` from the paths of the static build (no `..`, no absolute path, no symbolic link followed).
- **Progress** by files and bytes, cancellation, and a final report (sent, unchanged, deleted, errors).
- **Library:** `ssh2` (ADR-0029).

### PU-06 — Site URL

The site URL (`settings.url`, used by the sitemap and absolute URLs) stays the user's choice. If it is empty, the Publish dialog says so (sitemap and absolute URLs missing) and links to the setting; it is never filled in silently.

### PU-07 — Interface

- A **Publish** action next to the export: choice of the target, summary (server, folder, number of files, date of the last publishing), then progress and report.
- Targets are managed in the Publish dialog itself: add, test, edit, delete (one place for the whole task).
- Without the desktop application, the Publish action is absent; the export and the ZIP stay.
- Everything through `t()` in both catalogs; user guide (new chapter: publish by SFTP, publish on Netlify with the ZIP; appendices A and B) and screenshots in both languages.

## 5. Acceptance

- **PU-A:** on a machine without Node or npm, network cut, the desktop application builds the Atelier Nord demonstration site; the ZIP served by a plain static server gives the same pages as `npm run demo:site`. The fidelity bench stays green. The same ZIP deployed by hand on Netlify Drop gives a working site, 404 page and redirects included (manual check).
- **PU-B:** against an SFTP server of the tests (in process, with `ssh2`): first publishing, second publishing that sends only the modified file, refusal on a changed host key, deletion limited to the manifest, interrupted transfer that leaves no half-written file, refusal of a path outside `remotePath`. No secret in the project, the archive, the export, the logs or the API responses (test). Keychain access tested through a fake keychain; a manual check on macOS and Windows.

## 6. Decisions

[ADR-0029](../architecture/adr/ADR-0029-publishing.md): bundled build dependencies, secrets in the system keychain through the desktop shell, `ssh2` as the SFTP dependency, publishing in the desktop application only.

## 7. Out of scope

- FTP and FTPS (a later phase if hosts without SFTP are a real need).
- Publishing through the Netlify or Vercel API (§8), by Git, or to other hosts (Cloudflare Pages, GitHub Pages, S3…): the target model must allow them, without implementing them.
- Publishing from the hosted instance.
- Domain and DNS management, HTTPS certificates: they stay with the host.
- Scheduled or automatic publishing, rollback from the Studio, preview deploys.
- Publishing the Astro sources so that the host builds them.

## 8. Deferred: Netlify and Vercel API

Studied on 11/29/2026, to reconsider if the ZIP is not enough:

- **Netlify:** deploy by digest (`POST /api/v1/sites/{site_id}/deploys` with `{ "/path": sha1 }`, then `PUT /api/v1/deploys/{deploy_id}/files/{path}` for the files listed in `required`). Authorization without a secret in the application through OAuth **tickets** (`POST /oauth/tickets`, then `https://app.netlify.com/authorize?response_type=ticket&ticket=…`, then `POST /oauth/tickets/{id}/exchange`); it needs a Netlify OAuth application registered for Netvolution Studio. Alternative: a personal access token.
- **Vercel:** upload of each file (`POST /v2/files`, header `x-vercel-digest`), then `POST /v13/deployments` with `files: [{ file, sha, size }]`, `projectSettings.framework: null`, `target: "production"`. "Sign in with Vercel" needs a client secret for the code exchange, and its permissions on the REST API were in private beta: a user's access token would be the only option for a desktop application.
