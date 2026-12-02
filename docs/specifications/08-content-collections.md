# Evolution — Content collections (local database)

**Document:** `docs/specifications/08-content-collections.md`
**Version:** 1.0
**Depends on:** `00-foundations.md` (§3.3 CMS independence, §3.4 content separate from the composition, §3.5 static publishing), `02-site-builder.md` (SB-06 media, SB-10 export, SB-11 checks, SB-12 archive), ADR-0008 (per-project persistence), ADR-0020 (rich text)
**Decision:** [ADR-0032](../architecture/adr/ADR-0032-content-collections.md) (accepted) · **Delivered (CO-A to CO-E)**

## 1. Starting point

- Every page is composed by hand: a blog of 40 articles means 40 pages, each one designed, and a change of layout means 40 changes.
- Many sites are static but fed by repeated content: articles, products of a catalog, events, team members, testimonials, job offers. The layout is the same; only the data changes.
- The foundations already separate the composition from editorial content (00-foundations §3.4, CLAUDE §4), without a content store so far.

## 2. Principle

**Collections of entries, stored in a local SQLite database of the project, poured into templates designed in the canvas, and exported as a static site.**

- **The designer defines the structure** (a collection and its fields), **then the templates** (a list, a detail page), **then the content is entered** in forms, not in the canvas.
- **Static output.** The export turns every ready entry into pre-rendered HTML. The public site never queries a database (00-foundations §3.5): a change of content goes online with a new build.
- **Reversible.** The exported Astro sources carry the data as readable files with a typed schema (Astro content collections), understandable and editable without Netvolution (CLAUDE §1, §6).
- **No new dependency for the database.** Node's built-in `node:sqlite` module (Node 26, bundled in the desktop application, present in the Docker image) reads and writes the database. Checked: SQLite 3.53 through `DatabaseSync`, no warning.

## 3. Model

### CO-01 — Collections and fields

A collection has an id, a name, a singular label ("Article"), a slug field, and fields:

| Type | Stored as | Notes |
|---|---|---|
| `text` | TEXT | Maximum length optional |
| `longText` | TEXT | Paragraphs, no formatting |
| `richText` | TEXT (JSON) | The rich text model of ADR-0020, validated like a component's |
| `number` | REAL | Minimum, maximum, decimals |
| `boolean` | INTEGER | |
| `date`, `dateTime` | TEXT (ISO 8601) | |
| `image`, `file` | TEXT | Id of an asset of the media library (SB-06), never a path |
| `link` | TEXT (JSON) | The link model of the site (page, URL, e-mail, phone) |
| `select` | TEXT | One value among the options declared |
| `reference` | TEXT | Id of **one** entry of another collection (a product's category, an article's author) |

- Every field has a stable id, a label, `required`, and an optional help text. The id never changes: renaming a field only changes its label. `required` applies to ready entries: a draft may be incomplete.
- Every entry has system fields: `id`, `slug`, `status` (`draft` or `ready`: only ready entries are exported; "publish" means sending the site to a host, GLOSSARY.md), `createdAt`, `updatedAt`. No scheduled publishing in this version (§10, D5).

### CO-02 — Storage

- **Definitions in the site model.** The collections and their fields are part of the site (`site.collections`, validated by `loadSite`, versioned with `schemaVersion`): the templates refer to them, and the checks need them.
- **Entries in `content.sqlite`**, in the project folder (ADR-0008), one table per collection, one column per field, named after the field ids (never after labels typed by the user). Unique slug per collection. References are checked by the server on every write (the referenced entry must exist); an entry used by others cannot be deleted until the references are removed. No SQL foreign key: SQLite cannot drop a column that carries one.
- **Schema changes** are applied to the database as migrations in one transaction: adding a field adds a column; removing a field asks for a confirmation that names the number of filled values, then renames the column out of the way (`_removed_<field>_<date>`): its data is no longer used but stays recoverable by hand, as deleted projects are (ADR-0008); a removed collection's table is renamed the same way; changing a field's type is refused (§10, D6): the designer adds a new field and removes the old one.
- **WAL mode** and one writer (the Studio server); the database is never served as a file.
- **Archive (SB-12)** carries the entries as JSON (`entries`, by collection), checked as when entered when the archive is imported (invalid entries are left out and counted); the duplication of a project copies `content.sqlite`. Site templates (CS-02) carry the collections and optionally sample entries.
- **Undo:** entering content is not part of the canvas history (ADR-0003). Each entry keeps its previous version, restorable in one click (§10, D7).

## 4. Templates

### CO-03 — Bindings

- A property of a node can be **bound to a field** instead of holding a value: `bindings?: { [prop]: { field, format? } }` on the node, next to `props` (the value in `props` stays as the placeholder shown when the field is empty).
- A binding is allowed only between compatible types: text field → text of a Heading, Text or Button label; rich text → Text; image → Image; link → Button or link target; date → text with a format (in the site language); number → text with a format.
- In the inspector, a bound property shows the field name and a button to unbind it. Styles are never bound.
- A node with bindings is valid only inside a context that provides an entry (CO-04, CO-05): `loadSite` and the checks refuse the others.
- **Delivered (CO-C):** `bindings?: { [prop]: { field } }` (no `format` yet: values follow the site language); command `setBinding`; in the inspector, inside a list, every compatible property offers *Bind to a field…*, and a bound one shows its field and *Unbind*. A binding to a removed or incompatible field shows the placeholder.

### CO-04 — Collection list

A new container component, `collection-list`:

- **Source:** a collection; **filter** (field, operator, value: equals, contains, before/after a date, reference to the current entry); **sort** (one or two fields); **limit**; **pagination** (page size, numbered pages `…/page/2/`).
- **Its child is the item template**, designed like any container (a card: image, heading, date, excerpt, "Read more" button), bound to the entry's fields; it is repeated for every entry.
- **Empty state:** a second child, shown when no entry matches.
- Layout of the repetition: the list is a Flex or Grid container (presets), so the responsive behavior is the designer's as usual.
- **Delivered (CO-C):** the list is a grid (3 columns by default); props `collection`, `sortBy` (a field, or the entry's creation or last change), `sortDir`, `limit` (1–100), `filterField`, `filterOp` (`equals`, `contains`, `before`, `after`), `filterValue`. Choosing the collection of an empty list (`setListCollection`) proposes a card: the first picture, the first text field as a heading, the next field as a text, each bound, their labels as placeholders. Removing a collection still shown by a list is refused. **Delivered (CO-E1):** `paginate` (one paginated list per ordinary page), numbered pages at `…/page/2/`, the list's limit being the page size; the navigation (`.ns-pagination`, previous, numbers, next, `aria-current`) is rendered by the list's view, in the canvas (first page) as in the export.

### CO-05 — Detail pages

- A page can be the **template of a collection**: its URL contains the entry's slug (`blog/{slug}`), one page is generated per ready entry.
- Its nodes are bound to the fields of the current entry; a collection list inside it can filter on the current entry (other articles by the same author, related products).
- **SEO of the generated pages:** title, description and image come from fields chosen by the designer (SB-08); the sitemap lists every generated page.
- A link to an entry (`link` of kind `entry`) is resolved to the URL of its detail page; a link to a deleted or draft entry is reported by the checks.
- **Delivered (CO-D):** `page.detail { collection, title?, description?, image? }`, set in the page settings (*Detail page*); one detail page per collection, never the home page, and its collection cannot be removed. Each ready entry gives a page at `<page slug>/<entry slug>`; the page itself is not exported alone. Every node of the page can be bound to the current entry (not the shared header and footer). The search title, description and sharing image come from the chosen fields, by default the first text field, the next text field and the first picture; the sitemap lists the entries' pages. A collection list can filter with *Same as the entry shown* (`sameAs`: same value of the field) or *Refers to the entry shown* (`refersTo`: a reference field pointing to it), the entry shown being left out. Links of kind `entry` are offered by the inspector and the rich text for the collections with a detail page; the checks report a link to a deleted entry (error), to a draft or to a collection without a published detail page (warning), and an entry's address taken by a page (error).

### CO-06 — Preview in the canvas

- The canvas renders the templates with **real entries**, read by the server: the list shows the first entries, the detail page shows the entry chosen in a selector of the document bar.
- Without entries, the placeholders of the bindings are shown.
- Fidelity (CLAUDE §6): the canvas and the export render the same entries with the same views; the fidelity bench gets a page with a list and a detail page.
- **Delivered (CO-D):** on a detail page, a selector of the document bar chooses the ready entry shown (the first by default). **Delivered (CO-E2):** the fidelity bench renders the `catalog` fixture (`fixtures/entries/catalog.json`): its paginated list, the page of its first product and of its first category, canvas against export.

## 5. Entering content

### CO-07 — Data interface

- A **Content** space next to the pages: the collections, each one as a table (columns chosen, search, sort, filter by status), and a form per entry generated from the fields (rich text with the same toolbar as ED-B, picture from the media library, date picker, reference picker).
- Save per entry, with validation of the fields (required, types, unique slug) in the form and again on the server.
- **Delivered (CO-B):** a *Content* button of the toolbar replaces the canvas with this space (the canvas stays loaded). Saving a collection's structure saves the project, so that the server brings the database to it; a media added from an entry form is saved the same way. The type of a saved field is locked in the form. Structure changes are the commands `setCollection` and `removeCollection` (undoable, permission `site`).
- **Collection editor** (designer): add, reorder, rename, remove fields; impact of a removal shown before confirmation.
- Everything through `t()` in both catalogs; user guide chapter "Blog, catalog, events: content collections" in both languages, with screenshots.

### CO-08 — AI assistance

The editorial assistant (CS-08) can propose an entry or rewrite a field, through typed commands on the entries, previewed and approved by the user like the others (CLAUDE §8). Optional in the first batches.

## 6. Export

### CO-09 — Astro sources and static build

- The data of the ready entries is written to `src/content/<collection>.json`, with `src/content.config.ts` declaring each collection with Astro's `file()` loader and its schema (zod): typed, readable, editable without the Studio.
- Lists are generated from the content collection (`getCollection`, filter, sort, `paginate()`); detail pages are `src/pages/<path>/[slug].astro` with `getStaticPaths`.
- Drafts are left out at export time.
- Media referenced by entries are exported like the others (SB-10), with their variants.
- The README of the export explains where the data is and how to add an entry by hand.
- **A copy of the database** goes with the sources, `data/content.sqlite` (§10, D8): the ready entries only (no draft, no previous version), for reuse in other tools. It is outside `public/`, so never part of the static build, the ZIP or a publishing.
- **Delivered (CO-E1):** the content runtime (`packages/core/src/document/content-runtime.ts`: formatting, filter, sort, pages, links, and the conversion of a bound value into the props of a view) is used by the canvas and copied verbatim to `src/lib/content.ts`; a test checks that, for every bindable property of every component, it gives the props the component itself would. `src/lib/site.ts` holds the fields, page addresses, media and detail pages, and loads the entries with `getCollection`; `src/lib/content-media.ts` the variants of the entries' pictures. Detail pages are `src/pages/<slug>/[slug].astro`, paginated pages `src/pages/<slug>/[...page].astro`, both with `getStaticPaths` (the pages of a list are counted with the runtime rather than `paginate()`, for the `…/page/2/` addresses). The fields of the collections are exported even when no page shows them. Technical text properties (video address and title, form address, field name) cannot be bound.

### CO-10 — Checks (SB-11)

Errors: required field empty in a ready entry, reference to a missing entry, slug conflicting with a page, binding to a removed field or of an incompatible type. Warnings: picture without alternative text, collection without detail page whose entries are linked, list whose filter matches nothing.

**Delivered (CO-E1):** all of them; a required field left empty can only come from a later change of the structure, and is refused by the content collection's schema at build time.

## 7. Security and performance

- Every value is validated against its field on input and before export; texts are escaped by the views, rich text goes through the ADR-0020 model, never as HTML.
- SQL only through prepared statements; table and column names come from validated ids, never from labels.
- Image and file fields hold asset ids (no path); the database file is never served.
- **Volumes: hundreds of entries** per collection (§10, D9). Limits checked by `loadSite` and the server: 20 collections, 50 fields per collection, 2 000 entries per collection; build time of 500 entries with pictures measured and stated in the guide.
- **Delivered (CO-E2):** `npm run measure:content [N]` exports the catalog with N products (500 by default), each with its own JPEG 1200×900, and builds it: on an Apple M4 Pro, 5.5 s for the first `astro build` (752 pages, the pictures optimized), 1.6 s for the next ones (pictures in Astro's cache); the export itself takes 0.2 s.

## 8. Development plan

| Batch | Content |
|---|---|
| CO-A | Collection model in the site, `content.sqlite` with migrations, server API of the entries, tests |
| CO-B | Content space: collection editor, table, entry form |
| CO-C | Bindings and the `collection-list` component in the canvas, with real entries |
| CO-D | Detail pages, links to entries, SEO and sitemap of the generated pages |
| CO-E | Astro export (content collections, pagination), checks, fidelity bench, demonstration, guide |

**Delivered (CO-E2):** `npm run demo:catalog` builds a catalog through the Studio's interface only (collection, five ready entries and a draft with their pictures, a paginated list, a detail page with its search fields), exports the static site, stops the Studio and checks the served site: pages of the list and of each entry, no draft, sitemap, WebP pictures, no script, accessibility (axe), entries in `src/content/` and in `data/content.sqlite`. Guide chapter 11, "Content collections", in both languages.

## 9. Out of scope

- A database queried by the public site; dynamic search, comments, forms writing into the database.
- Automatic rebuild and publishing when content changes, or at the date of a scheduled entry.
- Connection to an external CMS or database (MySQL, PostgreSQL, Airtable, Notion…): the storage is local; external adapters stay possible later (00-foundations §3.3).
- Multi-language entries (one site language, as today).
- Import of a WordPress blog (CLAUDE §1).
- Planned later: CSV import and export of a collection, RSS feed of a collection, several references per field (tags), scheduled publishing, type changes of a field.

## 10. Decisions (12/02/2026)

Settled on 12/02/2026:

1. **First use case: a catalog** (products with picture, price, category, description; a list page with pagination and filter by category, a detail page). It is the demonstration of CO-E.
2. **CSV import and export:** later, planned (a catalog is often kept in a spreadsheet); the field types and the validation of CO-01 must allow it.
3. **RSS feed:** later.

4. **References:** a single reference per field in this version (one category per product); several references (tags) later.
5. **Scheduled publishing:** not now.
6. **Type changes of a field:** never in this version; safe conversions possibly later.
7. **History of an entry:** the previous version only.
8. **Data in the export:** the JSON of the content collections, and a copy of `content.sqlite` with the ready entries.
9. **Volumes:** hundreds of entries; thousands are not the target of this kind of site.
10. **Editor mode:** the editor enters content (07-editor-mode.md, EM-05); the structure of the collections is reserved to Creator mode.
