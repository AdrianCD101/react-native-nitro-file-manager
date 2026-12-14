# Coding standards

Read during review. Judgement rules only: nothing lint, typecheck or CI can check.

## Worth fixing

Verify every finding against `HEAD` and `docs/adr/` before reporting it: quote the live line on
`HEAD`, and treat an intentional ADR trade-off as a design revisit (ask before reopening), not
a bug.

A finding becomes a **bug** (an issue or fix) only with a real-app **repro**: the steps a
shipping app and its user take through public APIs on a supported device to reach it, and a
test that goes red on it with real inputs. Fix it when it loses or corrupts data, crashes,
breaks an OS contract, or gives a wrong result the app cannot detect. Fix a wrong error code or
message only when the docs promise otherwise and the change is small. File one bug per issue.

A finding whose only repro needs a seam that pauses native code, a microsecond timing window,
an unverified OS guess, an OS setting no user changes, a faked provider answer, or a concurrent
writer at the same path — or whose worst harm is GC-timed cleanup or hygiene — is a **gap**:
record it as an `Untested:` line or one ADR sentence, and leave the code as it is.

In an audit report, split findings into **Bugs** and **Gaps**; file issues for **Bugs** only.

Flag:

- A behaviour change whose commit or PR names no repro.
- A review, audit report, or issue that cites stale code, queues gaps as work, bundles hygiene
  with a bug, or re-raises an ADR decision without naming it.

## Harness or Argent

Every behaviour change ships with proof.

- **Harness** (`example/__tests__/`) when the library decides the outcome: staging, cleanup,
  counters, settlements, the presentation gate, hashes, error codes, injected faults. Reach races
  and failures through the `*TestHooks` seams.
- **Argent e2e test** (`.argent/e2e/`) for one fact only the real OS can supply, as ADR-0025
  defines it. A new system-UI feature gets a one-off `argent-test-ui-flow` check through its QA
  driver, not a new saved test.

Flag:

- A system-UI, foreign-storage or lifecycle change with no real-OS check: the saved Argent tests
  for that screen, or a one-off `argent-test-ui-flow` check.
- A new saved Argent test for an OS fact the saved tests already cover.
- A Harness suite that asserts on a test hook it does not reset. Only the JS runtime resets between
  test files (`resetEnvironmentBetweenTestFiles: "runtime"`), so native state carries over.
- An Argent test that checks more than its one OS fact, such as settlement counts, staging or
  hashes.
- An Argent test that drives another app's screens, taps coordinates in the app's own screens,
  compares pixel baselines, rotates the device, or browses folders in Files or DocumentsUI where
  `initialDirectory` could pin the folder.
- A deleted Argent test whose library checks have no Harness test.
- A Metro reload offered as proof of a rebuild or of process death. It proves neither.

## Platform files

- A one-platform Harness test lives in `<subject>.ios.harness.ts` or
  `<subject>.android.harness.ts` (ADR-0016).
- A shared test keeps small per-platform differences, and Android API-level gates, as branches
  inside the test.

The oxlint rule `local/harness-platform-files` catches the mechanical cases. Flag what it cannot
see: a shared test whose body is mostly per-platform branches. It belongs in the two platform
files under one title.

## QA drivers

An Argent e2e test reads one verdict line, its OS fact, from a driver screen in
`example/src/<module>/`.

- The driver owns its fixture: prepared on mount, removed on unmount.
- Expected values come from fixture constants, never from library output.
- Each action renders its own verdict, plus one summary verdict.

## ADRs and Glossary

Follow `docs/agents/domain.md` when adding or editing ADRs or `GLOSSARY.md`.

Flag:

- An ADR edit that appends dated history, prerelease notes, commit SHAs, `"before this"` /
  `"used to"` prose, or one-off manual run logs instead of rewriting cleanly in present tense.
- A new ADR that logs a changelog, feature spec, or reversible choice instead of a hard-to-reverse
  trade-off.
- A rule duplicated across ADRs, or a behaviour or API change that contradicts an existing ADR or
  `GLOSSARY.md` without reconciling it.

## Skills

Each skill under **Native work** in `AGENTS.md` is a review standard for the code it covers.
Load it for each area the diff touches, and cite the skill and its rule with each finding.

## Comments

Comments explain what the code cannot: public contracts, _why_ a choice exists, OS quirks, and
invariants (Google Style Guide / Ousterhout).

- **Public API** (`src/`, `src/specs/`, `src/types/`, `test-hooks/specs/`): doc-comment the
  contract, error codes, and platform caveats.
- **Internal code** (`src/internal/`, `ios/`, `android/`, `example/`, tests): leave helpers,
  local types, and UI components bare by default; add a one-line comment only for a non-obvious
  _why_, OS quirk, or invariant.
- **Unsafe casts:** `typescript/no-unsafe-type-assertion` flags an unsafe narrowing cast. When the
  cast is justified, the line above it says why:
  `// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- <the invariant that makes it hold>`.
- **Landmarks:** use section comments only when a long file holds distinct, unrelated groups.

Flag:

- A comment that restates the next line, a function's signature, or obvious control flow.
- Doc comments (`/** ... */`, `///`) on private helpers, local types, or small UI components whose
  names already say what they do.
- Multi-sentence narration where one line states the constraint, or a stale comment that no longer
  matches the code.

## Cognitive Complexity

Score every hand-written function the diff adds or changes (Swift, Kotlin, TypeScript) with
SonarSource's [Cognitive Complexity](https://www.sonarsource.com/docs/CognitiveComplexity.pdf).
Skip `nitrogen/generated/`.

- +1 per break in linear flow: `if`, `else if`, `else`, ternary, `switch` or `when` (once),
  each loop, `catch`, a labelled jump, each run of like logical operators, recursion. A Swift
  `guard` counts as an `if`.
- +1 more per nesting level for `if`, ternary, `switch`, `when`, loops and `catch`. Closures,
  lambdas and nested functions raise the level without scoring.
- Shorthand scores nothing: `?.`, `??`, `?:`, `try?`.

Flag (for functions the diff adds or whose score it raises; skip pre-existing complexity the diff did not worsen):

- A function over 15, with its score and the costliest structures.
- A function at 10 or more where one extraction or early return would cut the score sharply.
