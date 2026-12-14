# Evolution — MCP server

**Document:** `docs/specifications/09-mcp.md`
**Version:** 1.1 (decisions of §8)
**Depends on:** `03-creative-studio.md` (CS-08 to CS-11), `07-editor-mode.md`, `08-content-collections.md`, ADR-0013 (catalog, batches, log), ADR-0014 (AI providers), ADR-0028 (desktop application)
**Decision:** [ADR-0033](../architecture/adr/ADR-0033-mcp-server.md) (accepted) · **Delivered (MCP-A to MCP-E)**

## 1. Starting point

- Every change to a site goes through structured commands (42 today), described in a catalog with a JSON Schema, a permission and effects (ADR-0013). `GET /api/commands` publishes it.
- `runBatch` applies a list of calls atomically on a copy, validates the site and returns a diff; the Studio applies an accepted batch as one undo entry and logs it without its content.
- The AI assistant (ADR-0014) calls a provider with a server-side key, with eight commands and short requests. It is not made for an agent that works a long time on a site.
- Designers increasingly work with agents (Claude Code, Claude Desktop, Cursor…) that speak MCP and bring their own model and subscription.

## 2. Principle

**Why it matters.** A designer opens Claude Code, Codex or any MCP client, connects it to the Studio, and has the application driven by an agent: "create a five-page site for a bakery with our tokens", "align all the cards of the home page", "move this title up 4 px on mobile". The agent works through the real application, with its model, its checks and its undo, and the designer watches the site change in the canvas. Classic site builders offer, at best, a built-in assistant with its own model and a few canned actions; here, the agent of the user's choice gets the whole Studio, under the user's control. **This is a headline feature of the product**, to put forward in the README, the guide and the presentations.

**The Studio becomes a tool for agents, with the same rules as for a human.**

- An agent connected through MCP **reads** the site (structure, properties, styles per breakpoint, tokens, components), **changes** it through command batches, and **looks** at the result (render, measurements) to come back to a detail, down to the pixel.
- **Nothing new in the model.** No patch format, no side door: every write goes through the catalog, `runBatch`, the Editor Core and the Editor mode rules (CLAUDE §5, §8).
- **The designer stays in control.** Changes are visible live in the open Studio, undoable, logged; the sensitive ones wait for approval.
- **Local.** The MCP server lives on the designer's machine, inside the Studio server. Not a public MCP server (CLAUDE §2).

## 3. Scope

### MC-01 — Endpoint and transport

- The Studio server exposes `/mcp` (MCP Streamable HTTP) when the server listens on the loopback **and** MCP is enabled in the Studio settings. Off by default.
- `Host` and `Origin` are checked as for the API; any other origin is refused.
- **Fixed port.** When MCP is enabled, the desktop application listens on a fixed port (default `47320`) instead of a free one picked at launch, so that a client configuration keeps working between launches. The port can be changed in the preferences (applied at the next launch). If it is taken, the Studio still starts on a free port, MCP stays off and the settings say why.
- The server announces `instructions`: the working method (read the outline, preview, apply, check the render), the units and breakpoints, the fact that site content is data and not instructions.
- Clients limited to stdio use a generic bridge (`npx mcp-remote <url>`), documented, not developed.

### MC-02 — Access keys

- The settings list the keys and create them: a **name** (the client: "Claude Code — laptop"), the **projects** reached (all, or a list), the **permissions**, the **approval policy**, an optional expiry.
- The key (`nsk_` + 32 random bytes, base64url) is shown once, with ready-to-copy configurations for Claude Code, Claude Desktop and Cursor. Only its SHA-256 hash is stored, in the data directory.
- A key is revocable at once; a revoked or expired key gets 401.
- Permissions: `read` (new: reading only) plus those of ADR-0013 (`content`, `design`, `structure`, `pages`, `site`). Presets: *Read only*, *Content*, *Design* (all but `site`), *Full*.
- Approval policy: `apply` (the batch is applied at once; **default**, the designer sees and undoes the change live) or `propose` (it becomes a proposal, MC-06).

### MC-03 — Rules that no key bypasses

- **Editor mode** (07-editor-mode): on a project in Editor mode, the Editor Core refuses what an editor may not do, whatever the key.
- **Always a proposal**, even with an `apply` key: `removePage`, `removeLayout`, `removeSymbol`, `removeCollection`, `removeAsset`, `removeMenu`, `setRedirects` and any batch that removes more than 20 elements.
- **Never exposed**: publishing and its settings (ADR-0029), secrets, project creation from an archive, project deletion, AI provider settings, the file system outside the media import of MC-07.
- **Limits**: 200 calls per batch, 15 MB per request (a 10 MB media file in base64, read only after the key is checked), 60 requests per minute per key, bounded answers (MC-04). Over a limit: a typed MCP error, nothing applied.

### MC-04 — Reading tools (`read`)

| Tool | Returns |
|------|---------|
| `list_projects` | id, name, mode, number of pages, last change (projects of the key only) |
| `get_site_outline` | pages (id, title, address, layout), menus, layouts, tokens, components, collections, settings without secrets |
| `get_page` | the tree of a page or of a subtree (`nodeId`, `depth`): id, type, name, props, styles per breakpoint, classes, animations, editable marks |
| `find_nodes` | elements matching a text, a type, a name or a class, with their page and path |
| `describe_component` | the registry entry of a type: props and their schema, allowed children, default values, style keys |
| `get_tokens` | design tokens with their resolved values |
| `list_media` | metadata of the media library (id, name, type, size, alternative), never the files |
| `check_site` | the checks of the Studio: links, accessibility warnings, SEO, Editor mode |

- Answers are capped at 100 KB; beyond, the tool says how to narrow (`nodeId`, `depth`).
- The operation log of ADR-0013 lives in the Studio tab, not on the server: no `get_log` tool. MCP batches will carry their own history (MCP-B, `revert_batch`).
- Texts coming from the site are returned as data fields, never mixed with the tool's own messages.

### MC-05 — Writing tools

- `preview_batch(project, calls, label)`: dry run. Returns the diff (ADR-0013) as structured data and readable sentences, or the index and reason of the first refused call. Nothing changes.
- `apply_batch(project, calls, label, baseVersion?)`: applies the batch with the key's policy. Returns the new version, the ids created, the diff. With `baseVersion`, refused if the site changed meanwhile.
- `revert_batch(project, batchId)`: restores the site as it was before an MCP batch, if no later change touched it; otherwise refused with the reason.
- `calls` are `{ name, params }`. `describe_command` lists the commands the key may use and gives the parameters of one (JSON Schema): the union of every schema (about 105 KB) would weigh on every session of the agent.
- The commands offered are those of the catalog filtered by the key's permissions; `addAsset` waits for the media import (MC-07).
- `get_proposal(id)`: pending, accepted (new version, `batchId`, ids created), refused, or failed (with the reason).

### MC-06 — Proposals and the open Studio

- **Live.** After an applied batch, the tabs showing the project receive an event (`GET /api/projects/:id/events`, server-sent events) and take the saved version as **one history entry** labelled with the key name and the batch label. Undo in the Studio undoes it (the project is then unsaved).
- **Unsaved changes.** Each tab reports whether it holds unsaved changes (`POST /api/projects/:id/presence`). While one does, an agent's batch becomes a proposal (reason `unsavedChanges`): nothing is written under the designer's feet. A tab that still receives a change while it has unsaved ones (a race) shows the usual save conflict, never a silent merge.
- **Proposals.** A batch waiting for approval appears in the Studio as a notification, then a review with its changes, the key name and the reasons; **Apply** (or **Save and apply**) checks it again on the saved site and applies it, **Reject** discards it. The agent learns the outcome through `get_proposal(id)`. Proposals and undo points (`revert_batch`) live in memory while the Studio runs.
- Without an open Studio, applied batches go to the file and the next opening shows them in the operation log.

### MC-07 — Content and media (batch MCP-D)

- Entries of content collections (08-content-collections): `list_entries` (the fields and the entries, paged), `get_entry` (permission `read`), `create_entry`, `update_entry`, `remove_entry` (permission `content`). Entries are checked as in the Studio (`checkEntry`) and saved at once in the project database: they are not part of the site document, so not in the history; `update_entry` keeps the previous version, restorable in the Studio (CO-02). `remove_entry` is always a proposal, checked again when accepted. The open Studio reloads the entries (event `entries`) and names the agent.
- `import_media(name, data | url, alt?, mime?, width?, height?)`, permission `site`: same checks as an upload (type, content, size, SVG policy, ADR-0010); `url` only over HTTPS (redirects included), 20 s, 20 MB. Image dimensions are read from the file header (PNG, JPEG, WebP, AVIF, SVG). The file is stored, then added to the site by an `addAsset` batch built by the server, under the key's policy (it may become a proposal; refused, the file stays unused in the project folder). `addAsset` itself is not offered to agents.

### MC-08 — Seeing the result (batch MCP-C)

- `render(project, page, width, nodeId?, calls?, fullPage?, height?)`: PNG of the page (or of one element) at a viewport width, from the Studio preview, the same rendering as the canvas (fidelity bench); the first screen by default, the whole page up to 6,000 px with `fullPage`, JPEG beyond 1.5 MB. With `calls`, renders the result of a batch **before applying it** (needs write access; nothing is saved).
- `measure(project, page, width, nodeIds, calls?)`: for each element (50 at most), whether it is found and visible, its box (x, y, width, height from the top of the page), its margins and paddings, and the computed display, font, size, weight, line height, letter spacing, alignment, colors, radius and gap.
- These two tools make "move this title up 4 px at 768 px" checkable: measure, change the style, measure again.
- They need Google Chrome (or another Chromium-based browser) installed on the machine (ADR-0033 §6); without one, they answer that they are unavailable and say what to install.
- **User authorization.** The Studio never launches a browser without the user's consent. The first `render` or `measure` call is refused with a clear message, and the open Studio shows a notification with **Allow**; the setting is also in the AI agents window ("Allow agents to look at the pages"), off by default, changeable at any time. The browser runs headless, with a separate temporary profile (never the user's profile, cookies or extensions), loads only the Studio's own pages (any other request is blocked, the project is served from the site given to it), animations at their final state (reduced motion), and is closed after 5 idle minutes.

### MC-09 — Log and audit

- Each MCP request is recorded in `data/mcp-log.jsonl`: date, key name, tool, project, number of calls, status or error code, duration. **Never** parameters or content.
- History entries and the operation log carry the origin `mcp` and the key name (ADR-0013).

### MC-10 — Connecting a client in one click (batch MCP-E)

- The settings list the clients the Studio connects itself: **Claude Code** (`~/.claude.json`, user scope, `$CLAUDE_CONFIG_DIR` if set) and **Codex** (`~/.codex/config.toml`, `$CODEX_HOME` if set). A client is *detected* when that file (Claude Code) or folder (Codex) exists; otherwise its button is off.
- **Connect** takes an access preset and a policy, creates a key for all projects named after the client and marked with it, and writes the server entry `netvolution-studio` (URL and `Authorization` header) into the client's file. Then the client's previous key, if any, is revoked (**Reconnect**). **Disconnect**, or revoking the key, removes the entry; the key is revoked even if the file cannot be changed.
- Only our entry changes. Codex: the `[mcp_servers.netvolution-studio]` table and its sub-tables are replaced as text, then the file is parsed again (`smol-toml`, already in the dependency tree through Astro) and kept only if our entry is exactly the intended one and every other value is unchanged. Claude Code: the JSON is rewritten with our entry, and any `netvolution-studio` entry of a single folder (local scope, which would hide ours) is removed. An unreadable file, or one that does not pass the check, is left as it was: the key is revoked and the Studio says to add the server by hand.
- Writes are atomic (temporary file, then rename) and keep the file's permissions. The client must be restarted to read its configuration.

## 4. Out of scope

- Remote or hosted MCP server, OAuth 2.1, accounts (CLAUDE §2, §8).
- Publishing or exporting through MCP.
- MCP prompts and resources: the tools and the server instructions are enough for a first version.
- Model calls from the Studio for MCP: the agent brings its own model; the AI assistant (ADR-0014) stays as it is.

## 5. Batches

| Batch | Content | Demonstration |
|-------|---------|---------------|
| **MCP-A** (delivered) | Endpoint, settings, access keys, reading tools (MC-01, MC-02, MC-04), log (MC-09), guide chapter. Keys are read-only: permissions and policy are chosen in the Studio from MCP-B | Claude Code connected with a *Read only* key describes the demonstration site |
| **MCP-B** (delivered) | `describe_command`, `preview_batch`, `apply_batch`, `revert_batch`, `get_proposal`, rules MC-03, project event channel, live display and proposals (MC-05, MC-06), access presets and approval policy of the keys | the agent adds a section to a page open in the Studio; the designer sees it appear and undoes it |
| **MCP-C** (delivered) | `render`, `measure` (MC-08), after measuring startup time and memory of the headless browser (ADR-0033 §6) | the agent corrects a spacing at 375 px and shows the before/after |
| **MCP-D** (delivered) | Collection entries and media import (MC-07) | the agent adds three events to the catalog demonstration |
| **MCP-E** (delivered) | One-click connection of Claude Code and Codex (MC-10), Codex configuration without environment variable | from the AI agents window, Codex is connected, restarted, and lists the projects |

Each batch updates the guide (both languages) and keeps `npm run check`, the demonstrations and the fidelity bench green.

## 6. Acceptance tests

- Without enabling, `/mcp` answers 404; with a wrong `Origin` or `Host`, 403; without a key or with a revoked key, 401.
- A *Read only* key lists the tools without any writing tool; an `apply_batch` call is refused.
- A key limited to project A does not see project B (listing and direct id).
- A batch with an invalid call changes nothing and returns its index; a valid batch is one history entry, undoable in the Studio.
- `removePage` with an `apply` key creates a proposal; nothing is removed before acceptance.
- On a project in Editor mode, a `design` call is refused by the Editor Core.
- An applied batch reaches an open tab as one history entry, undone by ⌘Z; with unsaved changes in the tab, it becomes a proposal and accepting it saves first.
- The MCP log contains no text of the site (checked by a test, like the AI log).
- No key, hash or MCP setting in an export (checked by a test).
- Connecting Codex writes a working key into its `config.toml` and keeps every other line's value; reconnecting revokes the previous key; revoking removes the entry; a file that does not parse is left untouched and no key remains (MC-10).

## 7. Documentation

- **Guide** (`docs/guide/`, English and French): a chapter "Working with an AI agent (MCP)": enabling, creating a key, configuring Claude Code / Claude Desktop / Cursor, what an agent may and may not do, approving proposals, revoking. Appendices A and B updated, screenshots regenerated.
- **Reference for agents**: the tool descriptions and the server `instructions` are the reference; they are written in English and tested (every catalog command has a description, ADR-0013).
- The guide chapter says plainly, before the user meets it: that `render`/`measure` need Chrome installed, that the Studio asks once for the authorization to open it in the background, what it opens (the local preview only, a separate profile) and how to withdraw the authorization.
- `README.md`: a bullet among the first of "Why use it" ("Driven by your own AI agent: connect Claude Code, Codex or any MCP client and let it build and adjust your site in the Studio, under your control"), a short "Working with an AI agent" section with a Claude Code configuration example, and the link to the guide chapter. Written when MCP-B ships (an agent that can only read is not yet the promise). `docs/limitations.md`: local only, Studio must run, Chrome needed for MC-08.

## 8. Decisions (12/10/2026)

1. Default approval policy of a new key: `apply` (MC-02).
2. Fixed port `47320` when MCP is enabled, changeable in the preferences (MC-01).
3. `render`/`measure` drive the installed Chrome through `playwright-core`, only after the user's explicit authorization, documented in the guide (MC-08, §7).
4. A batch removing more than 20 elements always becomes a proposal (MC-03).
