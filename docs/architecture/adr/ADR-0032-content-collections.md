# ADR-0032 — Content collections: local SQLite, Astro content collections in the export

**Status:** Accepted on 12/02/2026 · **Date:** 12/02/2026 · **Ref.:** CLAUDE §4, §6, §8, ADR-0004, ADR-0008, ADR-0020 · **Specification:** [08-content-collections.md](../../specifications/08-content-collections.md)

## Context

Catalogs, blogs and agendas repeat one layout over many entries. Composing each one as a page does not
scale, and the foundations keep editorial content apart from the composition (00-foundations §3.4).
The public site must stay static and independent of the Studio (§3.5, §3.6). The target is hundreds
of entries per collection.

## Decision

1. **Definitions in the site, entries in a database.** Collections and fields are part of the site
   model (`site.collections`), validated by `loadSite`; the templates refer to them. The entries are in
   `content.sqlite` in the project folder: one table per collection, one column per field, named after
   the stable field ids.
2. **`node:sqlite`, no dependency.** Node's built-in module (`DatabaseSync`, SQLite 3.53 with Node 26)
   is present in the desktop application and in the Docker image. Prepared statements only; table and
   column names come from validated ids. WAL mode, the Studio server as the only writer.
3. **Migrations from the definitions.** Saving the site brings the tables to its collections, in one
   transaction, before `site.json` is written. Adding a field adds a column; removing a field or a
   collection renames its column or table out of the way (recoverable by hand, as ADR-0008); changing a
   field's type is refused in this version. References are checked by the server, not by SQL foreign
   keys (SQLite cannot drop a column that carries one).
4. **Bindings on the nodes.** `bindings?: { [prop]: { field, format? } }`, next to `props`, whose value
   stays the placeholder. A `collection-list` component repeats its item template; a page can be the
   template of a collection. The canvas and the export render the same entries with the same views.
5. **Export as Astro content collections.** `src/content/<collection>.json`, `src/content.config.ts`
   with the `file()` loader and a zod schema, `getStaticPaths` and `paginate()`. A copy of the database
   with the published entries goes to `data/content.sqlite`, outside `public/`.

## Rejected alternatives

- **Entries as JSON in the project:** no queries, no constraints (unique slug, references), a whole
  file rewritten at every save.
- **Entries inside the site document:** mixes content with the composition (CLAUDE §4), and every entry
  would go through the canvas history.
- **A generic table of entries with a JSON column:** no column types or constraints, a database
  unreadable from other tools.
- **An SQLite package (`better-sqlite3`):** a native module per platform to build, sign and notarize,
  for what Node provides.
- **The database read by the exported site at build time:** the exported sources would depend on a
  native SQLite driver and be harder to read; JSON content collections need nothing.

## Consequences

- A second persistence next to `site.json`. The archive (SB-12) carries the entries as JSON, checked on
  import; the server closes the database before copying or moving a project folder, so that its
  journal is merged.
- The checks (SB-11) span both: bindings, references, slugs.
- Content changes reach the public site only with a new build; no automatic rebuild.
- The node and site schemas gain optional fields: no migration of existing sites.
