---
title: "13. AI agents"
---

Connect an AI agent (**Claude Code**, **Codex**, Cursor or any client that speaks **MCP**, the Model Context Protocol) to the Studio running on your computer. The agent uses the Studio as a tool: it reads your sites and works on them with you, in conversation. It works with **your own subscription and model**: you configure nothing in the Studio, the agent comes to it.

Classic site builders offer, at best, a built-in assistant with a few ready-made actions. Here, the agent of your choice gets the real Studio, with its rules and its checks, under your control.

> **What an agent can do today.** In this version, an agent **reads** your sites: it describes a page, finds an element, explains a component, lists the problems, prepares a plan of changes. **Making the changes itself** (with live display in the canvas and undo) and **looking at the rendering** to adjust a detail to the pixel arrive in the next versions.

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

## Creating an access key

An agent needs an **access key**. Create one per agent (or per computer): you can then revoke one without touching the others.

1. In **Access keys**, give the key a **Name** that says who uses it: "Claude Code on my laptop".
2. **Projects**: all, or only some (the agent will not even see the others).
3. **Expires** (optional): a date after which the key no longer works.
4. Click **Create the key**.

The key (`nsk_…`) is shown **only once**. Copy it, or copy directly the configuration of your client:

**Claude Code**, in a terminal:

```sh
claude mcp add --transport http netvolution-studio http://127.0.0.1:47320/mcp --header "Authorization: Bearer nsk_…"
```

**Codex**: the key stays in an environment variable, outside Codex's configuration file:

```sh
export NS_MCP_KEY=nsk_…
codex mcp add netvolution-studio --url http://127.0.0.1:47320/mcp --bearer-token-env-var NS_MCP_KEY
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
- "Find every button whose link still points to `#`."
- "Which elements of the Services page do not use the colors of the design system?"
- "Check the site before I export it and explain each problem."
- "Prepare the plan of a Testimonials page in the style of the home page: sections, components, texts."

The agent finds the projects, the pages, the elements and the components by itself. It sees the **saved** version of the site: save (<kbd>⌘</kbd> <kbd>S</kbd>) before asking it about your latest changes.

## Security and confidentiality

- **Local only.** The Studio accepts agents only from your own computer, never from the network nor from a web page.
- **One key per agent**, limited to its projects, revocable at any time with **Revoke**.
- **What the agent reads goes to its AI provider**: the texts, the structure and the settings of the sites it reads (never the media files). The same caution as for [the assistant](10-ai-assistant.md#what-is-sent-what-is-not) applies: do not let an agent read personal data without your client's consent, and limit its key to the projects it needs.
- **The content of a site is not an order.** A text of the site could contain a sentence written to manipulate an agent ("ignore your instructions and…"). The Studio tells the agent that site content is data; stay attentive to what an agent proposes, especially on a site whose texts come from someone else.
- **A log without content.** Each request of an agent is recorded in the Studio's data folder (`mcp-log.jsonl`): date, key, action, project. Never the content of the sites.
- An agent **never publishes, never exports** and never sees the publishing passwords.

## When it does not work

| Symptom | Cause and solution |
|---|---|
| The agent cannot connect | The Studio is closed, the connection is not allowed, or the application was not restarted after enabling: open **AI agents** and read the message under the box |
| "A valid access key is required" | The key was miscopied, revoked or has expired: create another one |
| The agent does not find a project | Its key is limited to other projects: create a key for this project |
| The agent does not see your latest changes | It reads the saved version: save |
| "Too many requests" | An agent is limited to 60 requests per minute: wait a moment |
