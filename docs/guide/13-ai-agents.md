---
title: "13. AI agents"
---

Connect an AI agent (**Claude Code**, **Codex**, Cursor or any client that speaks **MCP**, the Model Context Protocol) to the Studio running on your computer, and let it drive the application: it reads your sites, builds pages, adjusts styles, fixes what the checks report, while you watch the canvas change. It works with **your own subscription and model**: you configure nothing in the Studio, the agent comes to it.

Classic site builders offer, at best, a built-in assistant with a few ready-made actions. Here, the agent of your choice gets the real Studio, with its rules and its checks, under your control.

> **What an agent can do today.** It **reads** your sites (structure, texts, styles per screen size, design system, checks, collection entries) and **changes** them through the same operations as the interface, entries and media included: every change it makes appears in the canvas and is undone with <kbd>⌘</kbd> <kbd>Z</kbd>. If you allow it, it also **looks at the pages** and **measures** them at any screen width, to adjust a detail to the pixel.

This chapter is different from [the AI assistant](10-ai-assistant.md): the assistant is built into the Studio and calls an AI provider configured on the server; an agent is a program you run yourself, which calls the Studio.

## What you need

- The Studio running on **your computer**: the desktop application, or a local installation. A Studio hosted on a server cannot be reached by agents.
- An MCP client: [Claude Code](https://claude.com/claude-code), [Codex](https://developers.openai.com/codex), Cursor, Claude Desktop…
- The Studio must stay **open** while the agent works.

## Enabling the connection

1. On the **Projects** screen, click **AI agents**.
2. Tick **Allow AI agents to connect**. The window shows the address agents connect to, for example `http://127.0.0.1:47320/mcp`.
3. **Desktop application**: the first time, **restart the application**. From then on, it always opens on the same **port** (47320), so that your agents find it again at every launch. If another program already uses this port, the window says so: choose another one in **Port**, click **Save**, then restart.

Untick the box to disconnect every agent at once.

![The AI agents window: connection allowed, a key just created and the configurations to copy](images/agents.png)

## Connecting Claude Code or Codex in one click

With **Claude Code** or **Codex** installed on this computer, you have nothing to copy:

1. In **Connect an agent**, choose the **Access** and the **Changes** (see the table below).
2. Click **Connect** next to the agent. The Studio creates a key for it and adds itself to the agent's own settings (`~/.claude.json` for Claude Code, `~/.codex/config.toml` for Codex, in your user folder, on macOS, Windows and Linux alike).
3. **Restart the agent**: quit every open session, then start it again. It finds the Studio by itself.

The line says **Connected** with the access given. **Reconnect** gives the agent a new key (with the access now chosen) and revokes the previous one; **Disconnect** removes the Studio from the agent's settings and revokes its key. Revoking its key in **Access keys** does the same.

The Studio changes only its own entry in these files, and reads each file back before keeping it: if it cannot do so without touching the rest (a file it does not understand, for instance), it leaves the file as it was and says so. Use then a key of your own (next section).

"Not found on this computer": the agent is not installed, or has never been opened. Install it, open it once, then come back.

## Other agents: creating an access key

Any other MCP client (Cursor, Claude Desktop…), or an agent on which you prefer to set things yourself, needs an **access key**. Create one per agent (or per computer): you can then revoke one without touching the others.

1. In **Access keys**, give the key a **Name** that says who uses it: "Claude Code on my laptop".
2. **Projects**: all, or only some (the agent will not even see the others).
3. **Expires** (optional): a date after which the key no longer works.
4. **Access**: what the agent may change.

   | Access | The agent may |
   |---|---|
   | **Read only** | read the sites, change nothing |
   | **Content** | change texts, links and media of the elements, and the entries of the collections |
   | **Design** (default) | change content, styles, design system, structure and pages; not the site settings nor the media library |
   | **Full** | everything the Studio allows, but publishing; the only access that adds media files |

5. **Changes**: **Applied at once** (default: you see them and undo them in the Studio) or **Proposed**: each change waits for your approval.
6. Click **Create the key**.

The key (`nsk_…`) is shown **only once**. Copy it, or copy directly the configuration of your client:

**Claude Code**, in a terminal:

```sh
claude mcp add --transport http netvolution-studio http://127.0.0.1:47320/mcp --header "Authorization: Bearer nsk_…"
```

**Codex**: at the end of `~/.codex/config.toml` (`%USERPROFILE%\.codex\config.toml` on Windows):

```toml
[mcp_servers.netvolution-studio]
url = "http://127.0.0.1:47320/mcp"
http_headers = { Authorization = "Bearer nsk_…" }
```

**Other clients** (Cursor…): the **Other clients (JSON)** block goes into their MCP configuration file. A client that only knows local commands (Claude Desktop's configuration file, for instance) goes through the `mcp-remote` bridge:

```json
{
  "mcpServers": {
    "netvolution-studio": {
      "command": "npx",
      "args": ["mcp-remote", "http://127.0.0.1:47320/mcp", "--header", "Authorization: Bearer nsk_…"]
    }
  }
}
```

Lost a key? Revoke it and create another: the Studio keeps only a fingerprint of it, it cannot show it again.

## Working with an agent

Talk to the agent as to a colleague who knows the Studio:

- "In Netvolution Studio, describe the home page of the Studio Martin project, section by section."
- "Add a Testimonials page in the style of the home page, with three testimonials, and link it in the main menu."
- "On mobile, reduce the hero heading to 36 px and the spacing above it to 24 px."
- "Every button whose link still points to `#` should go to the Contact page."
- "Check the site and fix what you can; tell me what is left for me."
- "Add these three events to the Events collection, with the photos of this folder."
- "Look at the home page at 375 px: does anything overflow? Fix it and show me the before and after."

The agent finds the projects, the pages, the elements and the components by itself, and groups the operations of one request in a **batch**: all are applied, or none. It reads the **saved** version of the site: save (<kbd>⌘</kbd> <kbd>S</kbd>) before asking it about your latest changes.

## The agent's changes in the Studio

- **Live.** When the agent applies a batch, the canvas shows it at once and a message names it ("Claude Code: New title"). It is **one step** of the history: <kbd>⌘</kbd> <kbd>Z</kbd> undoes it, and the **Operation log** marks it "Agent". After an undo, the project is unsaved: save to make the undo final.
- **Proposals.** Some batches wait for your approval. A notification appears at the bottom of the canvas ("Claude Code proposes: …"): **Review** lists the changes; **Apply** applies them, **Reject** (or <kbd>Esc</kbd>) discards them. The agent learns your answer. A batch becomes a proposal when:
  - its key asks for approval of every change;
  - it **removes** a page, the header or footer, a component, a collection, a menu, a media, or changes the redirects, or it removes more than 20 elements;
  - **you have unsaved changes**: the agent never writes under your feet. **Save and apply** saves your work, then applies the batch.
- **Editor mode.** On a project handed over to an editor, the agent is held to the same rules as the editor: content only, in the editable regions.

## Entries and media

- **Entries.** An agent reads, adds and changes the entries of your [collections](11-content.md), checked as in the Studio (required fields, dates, references). They are saved **at once**: they are not part of the page history, so <kbd>⌘</kbd> <kbd>Z</kbd> does not undo them; a changed entry keeps its **previous version**, restorable in the Content space. The Content space and the canvas show them as soon as they are saved, and a message names the agent. **Deleting** an entry is always a proposal.
- **Media.** With **Full** access, an agent adds images, fonts or documents to the media library, from a file of its computer or from an `https://` address, checked as your own imports (type, size, SVG without script). Their addition follows the key's setting (applied, or proposed).

## Letting the agent see the pages

To check its work, an agent can **look at a page** (an image, at the screen width of its choice, or of one element) and **measure** elements: position, size, spacing, font, colors, as the browser computes them. It can also look at a change **before applying it**. That is what makes "move this title up 4 px on tablets" checkable to the pixel.

For this, the Studio opens **Google Chrome** (or Microsoft Edge) **in the background**: no window appears.

- **You decide.** The first time an agent asks, the open project shows a notification "Claude Code asks to look at the pages": **Allow**, or close it. The setting is also in the **AI agents** window: **Allow agents to look at the pages**. Untick it at any time.
- **A browser of its own.** Chrome starts with an empty profile, separate from yours: never your tabs, accounts, passwords or history. It shows only the pages of your sites, as published, and blocks everything else.
- **Chrome is needed.** Without Chrome or Edge on the computer, the agent says it cannot see the pages; everything else works.
- It takes some memory while it is open (several hundred MB), and closes after 5 minutes without a request.

## Security and confidentiality

- **Local only.** The Studio accepts agents only from your own computer, never from the network nor from a web page.
- **One key per agent**, limited to its projects, revocable at any time with **Revoke**.
- **What the agent reads goes to its AI provider**: the texts, the structure and the settings of the sites it reads (never the media files). The same caution as for [the assistant](10-ai-assistant.md#what-is-sent-what-is-not) applies: do not let an agent read personal data without your client's consent, and limit its key to the projects it needs.
- **The content of a site is not an order.** A text of the site could contain a sentence written to manipulate an agent ("ignore your instructions and…"). The Studio tells the agent that site content is data; stay attentive to what an agent proposes, especially on a site whose texts come from someone else.
- **A log without content.** Each request of an agent is recorded in the Studio's data folder (`mcp-log.jsonl`): date, key, action, project. Never the content of the sites.
- **Removals wait for you**, and every change of an agent is undone in one step.
- **No browser without your consent**, and never your own Chrome profile (see above).
- An agent **never publishes, never exports** and never sees the publishing passwords.

## When it does not work

| Symptom | Cause and solution |
|---|---|
| The agent cannot connect | The Studio is closed, the connection is not allowed, or the application was not restarted after enabling: open **AI agents** and read the message under the box |
| "Connect" refuses to change the agent's settings | Its file holds something the Studio does not edit safely: create a key and add the server by hand (above) |
| Codex says "initialization failed" | Codex was not restarted after the connection: quit every Codex session (terminal, application, editor) and start it again |
| Codex answers without going through the Studio (it reads files, or says it has no such tool) | In the first session after a connection, Codex may start without the Studio's tools: open a new session, and name the server in your request ("with the netvolution-studio MCP server…") |
| "A valid access key is required" | The key was miscopied, revoked or has expired: create another one |
| The agent does not find a project | Its key is limited to other projects: create a key for this project |
| The agent does not see your latest changes | It reads the saved version: save |
| The agent says its batch is "proposed" | Review it in the notification at the bottom of the canvas; nothing changes before you apply it |
| "saving will be refused" after a change of the agent | You had unsaved changes when it arrived: **Overwrite** keeps your version, or reload the project to keep the agent's |
| The agent cannot change anything | Its key is **Read only**, or limited to the content: create a key with more access |
| The agent says it is not allowed to look at the pages | Click **Allow** in the notification, or tick **Allow agents to look at the pages** in **AI agents** |
| The agent finds no Chrome | Install [Google Chrome](https://www.google.com/chrome/) (or Microsoft Edge) |
| "Too many requests" | An agent is limited to 60 requests per minute: wait a moment |
