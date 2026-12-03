# Evolution — Editor mode

**Document:** `docs/specifications/07-editor-mode.md`
**Version:** 1.1 (vocabulary of GLOSSARY.md: Designer, Design mode, page template)
**Depends on:** `02-site-builder.md`, `03-creative-studio.md` (CS-03 reusable components), `04-direct-editing.md`, ADR-0003 (commands), ADR-0011 (symbol parameters)
**Decision:** [ADR-0031](../architecture/adr/ADR-0031-editor-mode.md) (accepted) · **In progress (EM-A delivered)**

## 1. Starting point

- The Studio has one kind of user: the **designer** (designer), who can change everything: structure, styles, tokens, layouts, custom CSS, settings.
- A client who maintains their own site afterwards (texts, pictures, a new event) gets the same interface. One wrong drag breaks the layout, and the client is lost among settings meant for the designer.
- Every change already goes through structured commands (`insertNode`, `moveNode`, `updateNodeProps`, `removeNode`…) in the Editor Core (ADR-0003). The AI assistant uses the same commands.

## 2. Principle

**Two modes of the same project: Designer and Editor.** The designer designs the site and decides what the editor may change. The editor changes the **content** only, in a simplified interface. The structure, the design and the position of the elements are frozen.

- **The rules are in the model, not only in the interface.** The Editor Core refuses a command the mode does not allow, whatever its origin: canvas, inspector, keyboard shortcut, batch, AI assistant (CLAUDE §8).
- **Content, not design.** What an editor changes ends up in the same document and the same export: the exported site does not know which mode produced it.
- **A guardrail, not an authentication.** In the desktop application, one person uses the machine: the Editor mode protects the site from mistakes, it does not stop someone determined (§9, D1). Real permissions need identities and a proven authentication, outside this specification (CLAUDE §8, 00-foundations §9).

## 3. Scope

### EM-01 — Mode of a project

- A project has a mode: `designer` (default, today's behavior) or `editor`.
- **Delivering.** The designer switches the project to Editor mode with a "Hand over to an editor" action; the mode is saved with the project, and the archive (SB-12) of a delivered project opens in Editor mode.
- **Returning to Design mode** asks for an explicit confirmation that names the risk (the design and the structure become changeable), without a password. The return is recorded with its date in the project.
- The mode is visible at all times in the document bar.
- Site templates (CS-02) carry the editable regions (EM-02) and the rights (EM-04), not the mode.
- **Delivered (EM-A):** `site.editor { mode: 'designer' | 'editor', rights? }`, absent meaning Design mode. No command changes it: delivering, returning and the recorded date of the return come with the designer's interface (EM-B).

### EM-02 — Editable regions, decided by the designer

The designer marks what the editor may change, on the canvas or in the tree:

| Mark | Effect in Editor mode |
|---|---|
| **Editable content** on a node | Its content properties can be changed (EM-03); not its style, its position or its children |
| **Repeatable** on a container | The editor can add, duplicate, reorder and remove its children (§9, D3) |
| Nothing | Read-only: visible, selectable for orientation, not changeable |

- **Nothing is editable by default** (secure by default, §9, D2). An **"Unlock all content"** action marks every node that has content properties, on a page or on the whole site; the designer then locks what must not move.
- **Repeatable containers:** adding an item duplicates an existing child, with its marks and its content as a starting point; when the children differ (a card with a picture, a card without), the editor picks which one to duplicate. A repeatable container keeps a minimum and a maximum number of children set by the designer (the last item cannot be removed if the minimum is 1).
- The marks are stored on the nodes (`editable?: { content?: true; repeat?: { min, max } }`), validated by `loadSite`, kept by copy, paste and duplication.
- **Constraints per content property** (§9, D7), set by the designer: maximum length of a text, required value, required alternative text of a picture, picture ratio (the picture is cropped to it). They are checked by the Editor Core and shown in the form.
- **Symbols (ADR-0011):** the parameters of a definition are already "what an instance may change". An instance in Editor mode exposes its parameters as editable content; the definition itself is never editable in Editor mode.

### EM-03 — Content properties

Each component declares in the registry which of its properties are **content** (the others are design):

- Heading, Text, rich text: the text, with the formatting allowed by the rich text model (ADR-0020) but no style.
- Image, Gallery: the picture from the media library and its alternative text; no crop or size outside what the designer allowed.
- Button, links: the label and the link target.
- Video, Icon: the source; list, accordion, tabs, carousel, marquee: the items when the container is repeatable.
- Form (ADR-0026): the labels and the receiving address.

A property that is not declared as content is design: frozen in Editor mode.

- **Delivered (EM-A):** `ComponentDefinition.content`, the list of content props, a subset of the inspector's fields (checked by the tests). The navigation and the links take their entries from the menus (`menus.edit`); the tabs, the containers, the collection list and the separators have no content props.

### EM-04 — Pages

- The editor can always change the title and the SEO metadata of a page (SB-08).
- **Rights declared by the designer** for the project (§9, D4), all off by default:

| Right | Allows |
|---|---|
| `pages.create` | Creating a page from a **page template** prepared by the designer (a page marked as a template, duplicated with its marks); the editor chooses the title and the slug |
| `pages.delete` | Deleting a page that is not a page template nor the home page; leaving a page out of the export (its `publish` flag: an *included* page, GLOSSARY.md) |
| `menus.edit` | Adding, renaming, reordering and removing menu entries (not creating or deleting a menu) |

- The layouts (header, footer: their editable regions follow EM-02), the tokens, the custom CSS, the redirects and the project settings stay in Design mode.

### EM-05 — Interface in Editor mode

- The canvas stays the main view: the editable regions are outlined on hover, the others are not selectable for editing.
- Direct editing of text in place (ED-01) and image replacement by double click are the main gestures.
- The inspector shows only the content properties of the selection, with the labels the designer gave (as symbol parameters do).
- **Content entry first** (§9, D8): when the site has content collections (08-content-collections.md), the Content space is the home screen of Editor mode; the pages come second.
- The tree stays visible, read-only, for orientation; the editable nodes are marked in it (§9, D5).
- Hidden: the component palette, the style panel, tokens, layouts, custom CSS, the AI design commands.
- Kept: undo/redo, responsive preview, preview of the site, export and publishing (06-publishing.md, §9, D6), the media library (adding pictures, not deleting those in use).
- Everything through `t()` in both catalogs; user guide chapter "Hand a site over to an editor" in both languages, with screenshots.

### EM-06 — Enforcement in the Editor Core

- The store knows the mode. Every command is checked against it before being applied: `updateNodeProps` only on editable nodes and content properties, `insertNode`/`moveNode`/`removeNode` only inside a repeatable container, by duplicating one of its children; style and site commands refused.
- A refused command returns a `Message` (key and parameters), shown to the user; a batch (ADR-0013) containing one refused command is refused as a whole.
- The AI assistant in Editor mode gets only the commands allowed (editorial assistance, CS-08); its proposals are filtered the same way before preview.
- The server checks the same rules on save: a site saved in Editor mode whose structure or design changed compared with the saved one is refused (defense against a modified client).
- **Delivered (EM-A):** `editorRefusal(before, after, registry)` compares the two versions of the site rather than the parameters of each command, so a new command cannot bypass it, and the server check of EM-D will reuse it. The store calls it after each command and `runBatch` after each call of a batch (the AI assistant included): a refused command returns `not-allowed` with an `editorMode.*` message and changes nothing. A new repeated item, or a new page, must have the same shape as an existing item, or a page template, except for its editable props; reusable component definitions and the inside of instances are read-only, except the parameters of an instance marked `content`.

## 4. Security

- Same validations as today on every input; the mode adds restrictions, never permissions.
- Editor mode is not an authentication. The hosted instance keeps its external access protection (ADR-0015); per-user roles are out of scope (§8).

## 5. Development plan

| Batch | Content |
|---|---|
| EM-A | Content properties in the registry; editable marks in the model; command checks in the Editor Core (tests only, no interface) |
| EM-B | Designer interface: mark nodes, "Unlock all content", repeatable containers, constraints, page templates, rights, delivering |
| EM-C | Editor mode interface: simplified inspector, canvas outlines, page creation from page templates |
| EM-D | Server check on save, AI assistant filtering, guide and screenshots |

## 6. Acceptance

- On the Atelier Nord demonstration site, the designer marks the texts and pictures of the home page and the team list as repeatable. In Editor mode: changing a text, replacing a picture, adding a team member from the model, then exporting gives a site whose structure and CSS are identical except for the content (comparison of the export).
- Every refused command is tested in the Editor Core: style change, move outside a repeatable container, deletion of a read-only node, token change, custom CSS, layout change, batch mixing allowed and refused commands.
- The AI assistant in Editor mode cannot produce a refused command (test with a stub provider).
- The fidelity bench and the demonstrations stay green.

## 7. Risks

- **Too strict, the mode is useless; too loose, it breaks the design.** The designer's marks are the answer; "Unlock all content" (EM-02) keeps the secure default without making the designer mark every node.
- **Repeatable content and responsive layouts:** an editor adding the fifth card in a grid of four must not break the layout; the designer's container must be a wrapping grid or flex (the check can warn).
- **Long texts** in narrow regions: the maximum length of EM-02, and a warning in the canvas when a text overflows its box.

## 8. Out of scope

- User accounts, authentication, per-user permissions, approval workflows, audit log per user.
- Simultaneous editing by several people.
- An editing interface separate from the Studio (standalone client administration).
- Changing the structure of the collections (08-content-collections.md) in Editor mode: the editor enters their content only.

## 9. Decisions (12/02/2026)

1. **Lock of the mode:** the designer delivers the project in Editor mode; returning to Design mode asks for a confirmation that names the risk, without a password (a password would be a home-made authentication, CLAUDE §8).
2. **Default:** nothing editable until marked, with an "Unlock all content" action.
3. **Repeatable containers:** the editor duplicates an existing child; no separate list of models in this version (simplest for both: what the editor adds looks like what is already there). A list of sections chosen by the designer can come later if a real need appears.
4. **Pages and menus:** rights declared by the designer (`pages.create`, `pages.delete`, `menus.edit`).
5. **Tree:** visible, read-only.
6. **Publishing:** allowed in Editor mode.
7. **Constraints per property:** in this version (maximum length, required, alternative text, picture ratio).
8. **Database:** content entry is the home screen of Editor mode when the site has collections.
