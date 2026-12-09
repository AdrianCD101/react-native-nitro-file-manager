# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root, or
- **`GLOSSARY-MAP.md`** at the repo root if it exists: it points at one `GLOSSARY.md` per context. Read each one relevant to the topic.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in. In multi-context repos, also check `src/<context>/docs/adr/` for context-scoped decisions.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## Proof sections in ADRs

An ADR's `## Proof` names the tests that assert it and the gaps found. It covers only what it names: a behaviour it does not mention was not checked. Update it when a cited test moves or a gap gets a test.

## Writing and updating ADRs

- **Pass the 3-part ADR bar:** record only decisions that are hard to reverse, surprising without context, and the result of a real trade-off. Changelogs, git provenance, feature specs, and reversible tooling belong in git or code, not `docs/adr/`.
- **Keep the body to 1–3 sentences:** state the context, decision, and _why_. Leave exhaustive _what_ (field lists, step-by-step flows) to the code and types. Use `## Considered options`, `## Consequences`, and `## Proof` only when they carry non-obvious value.
- **Rewrite in timeless present tense:** when a decision evolves, update the existing ADR cleanly rather than appending dated deltas, prerelease history, `"used to"`, `"before this"`, or commit SHAs. Never renumber when deleting an obsolete ADR.
- **Single source of truth:** one ADR owns a rule; related ADRs cite it (`ADR-XXXX`) rather than repeating paragraphs.
- **Keep `## Proof` repeatable:** list saved tests (repo-relative paths) and `Untested:` gaps only—omit one-off simulator, emulator, or debugger run logs.
- **Reconcile in the same change:** update any sibling ADR or `GLOSSARY.md` entry whose wording would otherwise conflict.

## File structure

Single-context repo (most repos):

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

Multi-context repo (presence of `GLOSSARY-MAP.md` at the root):

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← system-wide decisions
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← context-specific decisions
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
