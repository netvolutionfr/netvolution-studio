# Known limitations — milestones 1 to 3

**Status on 11/02/2026.** Limitations accepted for the delivered milestones and the changes that followed; some are for future work.

## Changes from 10/31 to 11/02/2026

- Borders, shadows, gradients and background images (ADR-0017): one shadow and one background image per element, border on all four sides at once; background images published without optimization (warning above 500 KB); no token in shadow and gradient colors.
- Imported fonts (ADR-0018): WOFF2 only; catalog of 25 free fonts with a Latin character set; the license of a font imported by hand is for the user to check.
- List component: bullets or numbers, one level, rich-text items.
- Fine typography, sticky elements and line breaks (ADR-0019, 11/01/2026). Rich text (ADR-0020): paragraphs, color per passage (literal value, no token), rich headings, gradient text over the whole element; no size or background on part of a text, no subheading or list inside a text.
- Gallery (ADR-0021): masonry with CSS columns (visual order by column), tiles, enlarge on click; no category filters, progressive loading or automatic slideshow.
- Marquee and carousel (ADR-0022): marquee of texts or images in CSS (no speed change on hover, no scroll-linked motion); image-only carousel (no composed slide, pagination dots or fade).
- Custom CSS (ADR-0023): one stylesheet per project (64 KB) and 8 classes per element; no element-specific CSS, no @font-face, @import or external resource; the stylesheet does not apply to the thumbnails of the section library; editor with simple syntax highlighting (no completion or folding).

## Milestone 3 delivered

- AI assistant (ADR-0014): single-turn proposals, reviewed as a diff without a preview in the canvas; quality not evaluated with a real model; quota counters in memory, without accounts; no streaming; real providers tested against fake servers. The canvas selection reaches only the built-in assistant: a future automation interface (MCP) could expose it read-only to an external agent, the proposals still going through the commands, the diff and human approval.
- Reusable components: parameters addressed by path (reordering a definition can move them), parameter list fixed at creation, update summarized without a detailed diff, saved sections specific to the project.
- Services: operation log limited to the session (neither persisted nor recording undos); global diff for site-level fields (tokens, menus…).
- Composition: handles and guides with the mouse only (the inspector fields cover the keyboard); no multiple selection (Shift+click, selection rectangle, select the siblings, then move, style or copy as a group) or rotation handle; no distance guides to the neighboring elements; the canvas only scales to fit, without zoom anchored on the pointer or panning. Multiple selection changes the selection model (one node today) and groups the commands into one transaction: an ADR first.
- Animations: one set of hover/focus transitions per element (they now compose with transforms); the reduced motion simulated in the canvas does not cut CSS transitions; no curve editor or timeline.
- Site templates: name and description entered through `prompt`, without a thumbnail; shared between installations by copying files.

## Milestone 2 delivered

- Projects, pages, design tokens, menus, header/footer, site preview, media library and richer components, SEO, checks before export, complete export (404, sitemap, robots, redirects, static build) and archive available. Demonstration: `npm run demo:site`.
- Components: YouTube/Vimeo video only (no local file), 20 icons; contact form without its own sending (ADR-0026: a service or the host's script receives the data), without attachment, radio button or conditional field; a closed accordion is edited through "Open" or the tree.
- Media library: no folders, file replacement or cleanup of orphans (fonts: see the changes of 10/31/2026). The bench no longer compares image pixels, optimized at build time (ADR-0010).
- Navigation: one submenu level, no closing with Escape; the collapsed menu opens in the flow. One header and one footer in the interface.
- Export: no contrast check in the Studio; sitemap and absolute URLs only when the site URL is set. The static build runs in the background with its progress (06-publishing.md PU-01); outside the desktop application, it still runs `npm ci` (network required).
- Trash (`data/trash/`) never emptied by the Studio, no restore from the interface.
- Milestone 1 documents (`data/documents/`) are imported from the Projects screen; their media (`data/media/`) are not carried over.

## Editing

- **Rich text.** Bold, italic and link; links are chosen in a small form (page, file or checked address). The editor relies on `execCommand`, deprecated but universally supported. Lists go through the List component (one level, no sublist); no inline headings.
- **Drag and drop.** During a drag, the page scrolls near the edges, but the target shown only updates on the next pointer move (the drop recomputes it). In the canvas (ADR-0025), an element is grabbed directly, but a parent container is selected first (layers); no multiple selection.
- **Clipboard** internal to the Studio tab. No exchange with the system clipboard, no pasting between documents: a media file missing from the target document is refused.
- **In-place editing** (ADR-0025): Heading, Text, Button, List, accordion and tab titles; the other texts (captions, alternative texts, navigation labels) in the inspector. The page's formatting toolbar does not show the state of the selected text (bold, link…). A text of an instance is editable only if it is exposed as a parameter.
- **Design tokens** (ADR-0009): no shadow tokens or editable breakpoints; fonts imported in WOFF2 only (ADR-0018); font and weight of text styles adjustable at the base breakpoint only in the panel.
- **Breakpoints.** The model accepts any number of breakpoints, but the interface cannot create them yet: desktop, tablet and mobile come with the templates.

## Persistence and media

- **No authentication in the Studio.** Locally, the API goes through the Vite server on 127.0.0.1. Hosted (ADR-0015, `deploy/README.md`), the Studio runs in a container behind nginx, which provides HTTPS and the password: anyone logged in has full rights, without accounts or roles.
- **Media.** One folder per project (`data/projects/<id>/media/`). No cleanup of orphan files. Raster images optimized when the export is built (WebP, `srcset`), SVG and files copied as they are.
- **Image dimensions** measured by the browser; the server only checks their form.
- **Closing a tab.** No local draft: the protection is `beforeunload`.

## Content collections (ADR-0032, in progress)

- Batches CO-A to CO-E delivered: collections, entries and their forms, collection lists and bindings, detail pages and links to entries, export as Astro content collections with pagination; demonstration `npm run demo:catalog`, build time `npm run measure:content`, guide chapter 11.
- **No visitor search or filter:** lists are fixed when the site is built; a new entry needs a new export (or publishing) of the site.
- **Export:** the pages read the ready entries from `src/content/` at build time, through `src/lib/content.ts`, a verbatim copy of the Studio's content runtime. An entry added by hand to the JSON gets its page and its place in the lists, but not in the sitemap, which is written at export time, nor an optimized picture unless it uses one already used by an entry (`src/lib/content-media.ts`). Static links to an entry (outside lists and detail pages) are resolved at export time.
- **Pagination:** one paginated list per ordinary page (not on a detail page, a header, a footer or a component), at `…/page/2/`; the page size is the list's number of entries. The navigation is numbered pages, previous and next, without ellipsis for many pages.
- Bound values are formatted in the site language (numbers, dates, the label of a choice); a format chosen per binding (`format`) is not offered. A list's filter compares one field with one value, or with the entry of the detail page it is on.
- A link to an entry that is not ready (a draft), or of a collection without a published detail page, is written as `#`: the checks before export report it. Menus and the fields of the entries cannot link to an entry yet (buttons, images and rich text can).
- The site preview (SB-09) shows the collection lists with their placeholders and does not open the pages of the entries; the canvas shows them, the entry of a detail page being chosen in the document bar.
- The canvas shows the ready entries of the collections saved on the server; a list without entries shows its empty state, or its card with the placeholders.
- Saving the structure of a collection saves the whole project, as does adding a media from an entry form: the server checks the entries against the saved site. Other unsaved changes of the project are saved with them.
- Undoing a change of structure after it was saved brings the old definition back in the Studio; a field removed then restored starts empty (its former values are set aside in the database, recoverable by hand).
- The vocabulary of the glossary (`GLOSSARY.md`) is not applied yet to the pages: the interface still says "Publish (include in the export)" for an *included* page.

## Languages (ADR-0024)

- **Interface, generated content and export translated.** The Studio, the components, the messages of the core and of the server go through the catalogs of `packages/core/src/i18n/locales/`; the interface opens in the browser's language when it has a catalog, else in English. The content the Studio writes into a site (default text of an element, sections, header and footer, new page, 404 page, accessible texts of the carousel, gallery and marquee) follows the site language (`settings.lang`), English when it has no catalog. The developer files of the export (README, `MEDIA.md`, `redirects/README.md`, comments) are in English.
- **Site templates**: Atelier Nord, Studio Orbe and Cabinet Valéor exist in French and English; the starter pages remain in French. Another language is added with a dictionary `templates/translations/<template>.<language>.json`.
- **Simulated assistant** (demonstrations and tests): it understands instructions in French and English, but its answers and the content it proposes remain in French.
- **Schema messages**: zod's own messages (types, lengths) stay in English whatever the language; only the messages written for the Studio are translated.
- **Changing the language** reloads the page; the choice is kept in the browser (`localStorage`), not on the server.
- **Right-to-left languages** are not supported.
- **History**: the milestone reports, studies and research (`docs/history/`) remain in French.
- **User guide** in English and French; its tutorial uses the English or French version of Atelier Nord.

## Rendering and export

- **Fidelity** measured on **Chromium only**, on one machine, with system fonts. Firefox, WebKit and web fonts are not covered.
- **Exported components** as `.tsx` rendered by Astro at build time (ADR-0002); React is not shipped to the browser. A "100% `.astro`" export would need another strategy (S2).
- **Sending to the canvas.** The full document is sent on every change; there is no measurement on a large page (R9).
- **Isolation.** The canvas iframe uses `allow-same-origin` (Vite server constraint, R3): no security isolation from the shell.
- **Readability of the export.** The exported CSS classes derive from ids (`ns-<id>`), without semantic names.

## Accessibility

- **Automated check** with axe-core (WCAG 2.1 A/AA rules, serious violations) on the exported pages and on the editor. A human review is still needed (CS-12).
- **Editor.** Moves within the same parent have a keyboard equivalent (<kbd>Alt</kbd>+↑/↓, ADR-0025); to another box: cut, select the target, then paste.

## Desktop application (ADR-0028) and device preview (ADR-0027)

- **Static build of an export** in the desktop application: offline, with the bundled dependencies and Node (ADR-0029); about 145 MB more in the installed application. Build jobs are kept in memory: they are lost when the application quits (the exported folders stay).
- **Publishing by SFTP** (06-publishing.md): one publishing at a time per project, password or OpenSSH key; the key file is chosen by its path (no file picker). A cut transfer can leave a `*.ns-tmp-*` file on the server. Not tried yet against real hosts, nor with the Windows and Linux keychains.
- **AI assistant** unavailable in the desktop application: no screen to enter a key yet.
- **No automatic update**. macOS is signed and notarized; Windows and Linux are not signed, and not tried yet.
- **Device preview**: view only (no selection or editing from the phone), over HTTP on the local network with a token. The phone must be on the same Wi-Fi as the computer. Reloading the Studio interrupts the live updates until the dialog is reopened.

## AI agents through MCP (ADR-0033, 09-mcp.md)

- **Collection entries** changed by an agent are saved at once, outside the history: ⌘Z does not undo them; the previous version of a changed entry stays restorable. An entry form open in the Studio while an agent changes the same entry keeps its own values: saving it overwrites the agent's (whose version becomes the previous one).
- **Media import**: a media whose addition is refused (proposal) leaves its file unused in the project folder. Dimensions are read from the file header; an unusual file can need `width` and `height`.
- **Render and measures** need Google Chrome or Microsoft Edge installed (no browser is bundled) and the user's authorization. They show the Studio preview: the same rendering as the canvas, not the Astro build (the fidelity bench keeps the two aligned). Resources outside the Studio (an external video, a font from another site) are blocked, so they are missing from the images. The browser takes several hundred MB while open (closed after 5 idle minutes).
- **Local only**, while the Studio runs: never the hosted container, never the local network. In the desktop application, the fixed port takes effect after a restart; if it is taken, MCP stays off until another port is chosen.
- **Saved version**: an agent reads and writes `site.json`. While a tab holds unsaved changes, its batches become proposals. A change arriving in a tab that became dirty meanwhile (a race) ends in the usual save conflict.
- **In memory**: proposals, undo points of `revert_batch` (50 at most) and the request counter (60 per minute per key) are lost when the server stops. `revert_batch` refuses once the site changed after the batch.
- **One writer at a time per project** for agents and proposals; a Studio save between the read and the write of a batch is not detected (a window of a few milliseconds).
- **Protocol written in-house** (no SDK): checked against the official SDK client (2025-11-25) and by tests for the 2026-07-28 revision; no streaming answers (SSE), no resources or prompts.
- The log `mcp-log.jsonl` grows without rotation.
