# ADR-0033 — Local MCP server

**Status:** Accepted on 12/10/2026 · **Date:** 12/10/2026 · **Ref.:** [09-mcp.md](../../specifications/09-mcp.md), ADR-0013, ADR-0014, ADR-0028, ADR-0031, CLAUDE §8

## Context

The AI assistant (ADR-0014) sends the user's instruction to a provider configured with an API key and turns the answer into a command batch. It suits short, one-off transformations. It does not suit the way designers now work with agents (Claude Code, Claude Desktop, Cursor…): a long conversation, the agent reading the site, changing it in many steps, checking the result, coming back to a detail.

The Model Context Protocol (MCP) lets such an agent use the Studio as a tool, with the user's own subscription and model, without any key in the Studio. The groundwork exists: the command catalog has the shape of MCP tools (ADR-0013), batches are atomic and validated, permissions exist, the operation log records the origin.

Three questions must be settled: where the server runs, who may call it, and how an agent's changes coexist with a project open in the Studio.

## Decision

1. **The MCP server is part of the Studio server**, on the endpoint `/mcp` (Streamable HTTP transport), stateless, each request answered with one JSON object. No separate process, no second implementation of the business rules: every write goes through `runBatch` and the Editor Core.
   - **No SDK** (amended at batch MCP-A). The official TypeScript SDK brings a web framework (express, hono), an OAuth stack and a dozen other packages; the subset the Studio uses (JSON-RPC over POST, `initialize`, `server/discover`, `tools/list`, `tools/call`, `ping`) is about two hundred lines in `apps/studio/dev-server/mcp/index.ts`. It speaks the 2026-07-28 revision (protocol version per request) and the earlier ones (2025-03-26 to 2025-11-25, `initialize` handshake, no session); interoperability is checked with the official SDK client.
2. **Local only.** The endpoint exists only when the server listens on the loopback (desktop application, local development) and the user has enabled it. It checks `Host` and `Origin` (DNS rebinding, already done for the API). The hosted container (ADR-0015) does not expose it: a remote MCP server needs OAuth 2.1 (MCP authorization) and identities, out of scope (CLAUDE §2, "public MCP server").
3. **Access keys.** A client authenticates with a bearer key created in the Studio, shown once, stored as a SHA-256 hash. A key carries a name, the projects it reaches, its permissions (`read` plus those of ADR-0013) and its approval policy (`apply` or `propose`). Keys are revocable. This is a capability key for a local tool, not a user account (no password, no session).
4. **The server is the single writer.** An MCP batch is applied to the saved site with the same optimistic concurrency as a save (ETag). The Studio tabs showing the project receive an event with the calls and the ids the server generated, and replay them as **one history entry** (origin `mcp`): the designer sees the change live and can undo it. A tab whose version is not the one the batch started from shows a conflict and offers to reload (never a silent merge).
5. **Human approval stays possible and is required for the sensitive part.** With a `propose` key, a batch becomes a pending proposal shown with its diff in the Studio, applied only when accepted. Whatever the key, removals of pages, layouts, components, collections and media always go through a proposal. Publishing (ADR-0029), secrets and project deletion are never exposed.
6. **Visual feedback** (render and measure) uses the Studio preview in the Chrome installed on the machine, driven headless by `playwright-core`, with a separate temporary profile; no browser is bundled. The Studio launches it only after the user has authorized it (a preference, asked at the first call, documented in the guide). Without Chrome or without the authorization, these two tools say so. Startup time and memory are measured at batch MCP-C.
7. **Fixed port.** With MCP enabled, the desktop application listens on a fixed port (default `47320`, changeable in the preferences) instead of a free one; if it is taken, the Studio starts anyway and MCP stays off.
8. **Default policy** of a new key: `apply`.

## Alternatives

- **One MCP tool per command (42 tools).** Natural, but each call is its own transaction: no atomic batch, no dry run, a long tool list. Kept instead: `preview_batch` / `apply_batch`, whose `calls` are a union of the command schemas, so the client still sees typed parameters.
- **A stand-alone stdio server reading the project files.** Simple to configure, but a second writer beside the Studio, conflicts with an open project, and the desktop sidecar already uses stdin/stdout (ADR-0029). Clients limited to stdio use a generic bridge (`mcp-remote`).
- **Driving the open Studio tab only.** Live, but no agent work without the Studio window, and the server becomes dependent on a browser session.
- **No key, loopback is enough.** Any local process or web page reaching the loopback could change sites; keys also give each client its own scope and audit trail.
- **OAuth 2.1 now.** Required for a remote server, disproportionate for a loopback one; kept for a future hosted MCP.

## Consequences

- No new dependency at MCP-A (`zod` was already used by the core); `playwright-core` at MCP-C if confirmed. Following a new revision of the protocol is our job: the tests pin the behavior expected by each supported version.
- The desktop shell (`desktop/src-tauri/src/main.rs`) picks the fixed port when MCP is enabled; agents reach the Studio only while it runs.
- A site designer is expected to have Chrome; without it, the agent works without visual feedback.
- The Studio gains a project event channel (server → tabs), reused later for other external changes.
- Commands must stay deterministic given their `newId` sequence (already the case: `CommandContext.newId`).
- Site content returned to an agent can contain text written to manipulate it (prompt injection): it is returned as data, destructive operations require approval, and keys are scoped.
- The log of ADR-0013 gains the origin `mcp` and the key name; content is still never logged.
