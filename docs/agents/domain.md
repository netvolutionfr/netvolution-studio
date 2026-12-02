# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/architecture/adr/`**: read the ADRs that touch the area you're about to work in.
- **`docs/specifications/`**: the specifications are authoritative for their scope (`CLAUDE.md` §2).

If `GLOSSARY.md` doesn't exist, **proceed silently**. Don't flag its absence; don't suggest creating it upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates it lazily when terms actually get resolved.

## File structure

Single-context repo: one product and one vocabulary, even though the code is split into npm workspaces (`apps/*`, `packages/*`, `tests/*`).

```
/
├── GLOSSARY.md
├── CLAUDE.md
└── docs/
    ├── architecture/adr/   ← ADR-0001 … (English, English file names)
    ├── specifications/     ← 00-foundations.md …
    └── guide/              ← user guide, English and French
```

New ADRs follow the existing numbering and format (`ADR-NNNN-<english-name>.md`, status line, context, decision, rejected alternatives, consequences).

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0011 (reusable components), but worth reopening because…_
