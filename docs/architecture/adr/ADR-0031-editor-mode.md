# ADR-0031 — Editor mode: content-only editing enforced in the Editor Core

**Status:** Accepted on 12/02/2026 · **Date:** 12/02/2026 · **Ref.:** CLAUDE §4, §8, ADR-0003, ADR-0011, ADR-0013 · **Specification:** [07-editor-mode.md](../../specifications/07-editor-mode.md)

## Context

A client who maintains a site after its delivery gets the whole Studio: structure, styles, tokens,
custom CSS. The Studio has no user accounts, and CLAUDE §8 excludes a home-made authentication.
Every change already goes through structured commands of the Editor Core, used by the interface, the
batches and the AI assistant.

## Decision

1. **A mode of the project, not a user role.** `designer` or `editor`, saved with the project. The
   designer delivers the project in Editor mode; returning to Design mode asks for a confirmation that
   names the risk, and is recorded with its date. No password.
2. **Permissions in the model.** Nodes carry `editable?: { content?: true; repeat?: { min, max } }`
   and constraints per content property; the project carries the rights `pages.create`,
   `pages.delete`, `menus.edit`. Nothing is editable by default; "Unlock all content" marks every node
   that has content properties.
3. **Content properties declared by the registry.** Each component definition lists which of its
   props are content; every other prop and every style is design.
4. **One check, in the Editor Core.** Before applying a command, the store checks it against the mode,
   the marks and the rights. A refused command returns a `Message`; a batch with one refused command
   is refused whole. The interface only hides what the core would refuse; the AI assistant gets the
   same refusals.
5. **The server checks again on save:** in Editor mode, a site whose structure or design differs from
   the saved one is refused.
6. **Repeatable containers duplicate an existing child**, with its marks; no separate list of models.

## Rejected alternatives

- **Password to return to Design mode:** a home-made authentication (CLAUDE §8), and a false sense
  of security on a machine whose user can edit the project files.
- **Checks in the interface only:** the AI assistant, the batches and the keyboard shortcuts would
  bypass them.
- **A separate editing application:** a second interface to maintain, out of scope (standalone client
  administration, CLAUDE §2).
- **Everything editable by default, locks by the designer:** a forgotten lock breaks the design;
  "Unlock all content" gives the same speed with a secure default.

## Consequences

- A guardrail against mistakes, not a security boundary: someone determined can return to Designer
  mode or edit the project files. Real roles need identities and a proven authentication (later).
- Every component definition gains its list of content props; a new component without it is
  read-only in Editor mode.
- The node schema gains optional fields: no migration.
