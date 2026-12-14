# react-native-nitro-file-manager

A React Native file system library on Nitro Modules: the ideas of Expo's new FileSystem API
(`File`, `Directory`, `Paths`, `FileHandle`), our own design. Specs in `src/specs/*.nitro.ts`
go through Nitrogen to Swift in `ios/` and Kotlin in `android/src/main/java/`. No shared C++.

Read `docs/adr/` before design work. New decisions are ADRs. Ask before reopening one.

## Library

- Scripts live in `package.json`. After editing a `*.nitro.ts`, run `bun run codegen`.
- A spec change touches three places: the `*.nitro.ts` file, both native implementations, and
  the mocks (`src/mock/`, `mock.d.ts`, `jest/`). Say which ones you did not update.
- The test hooks live in `test-hooks/`: specs, types, Swift and Kotlin classes, their hand-written
  registration and `testing.ts`. Only the example app compiles them (ADR-0037), so a hook spec
  change touches its spec and both native classes there, and no mocks.
- `nitrogen/generated/` is generated. Never edit it by hand.
- Usage docs are the site in `website/`. A change consumers can see updates its page
  in `website/content/docs/`; `website/AGENTS.md` has the rules.
- The entry classes (`src/FileSystemEntry.ts`, `src/File.ts`, `src/Directory.ts`) call native
  through `src/internal/`, such as `relocateEntry` for copy and move.

## Example app

`example/` is the app for tests and manual QA. Modules: `fileSystem`, `picker`, `sharing`,
`gallery`, `network`.

- `example/src/<module>/`: a module screen linking to its QA drivers, one screen per driver,
  driver logic in `checks/` (gallery UI pieces in `sections/`), and `*Screens.tsx` registering
  the group. A QA driver is a manual check named `AP-*`, `AS-*`, `AG-*` or `AN-*`.
- `example/App.tsx` only mounts the module screen groups. Never add screens or controls here.
- `.argent/e2e/`: saved Argent e2e tests, one OS fact each (ADR-0025). Search with `rg --hidden`.

To add a QA driver:

1. Create its screen in `example/src/<module>/`.
2. Add its route to `example/src/navigation/routes.ts`.
3. Register it in the module's `*Screens.tsx` group.
4. Link it from the module screen.
5. On mount, prepare the fixture it owns. On unmount, clean it up.

## Working rules

- Tests first: harness for behaviour, Jest for pure JS. Then native code.
- Writing or editing code: keep comments minimal per `CODING_STANDARDS.md` ("Comments") —
  doc-comment public APIs; internal code stays bare unless a single line states a non-obvious why.
- Parse external data once at the boundary, then pass typed values. Don't narrow with ad-hoc
  `typeof` checks or give functions `unknown` parameters (a `cause` in error handling is fine).
- Auditing, triaging, or filing a finding: apply `CODING_STANDARDS.md` ("Worth fixing") —
  only findings with a real-app repro become issues; report the rest as gaps.
- Staging, committing, branching and pushing stay with the user unless asked.
- Releasing, semver bumps, or pushing to `main`/`next`: `docs/agents/release.md`.
- Never record routine checks (lint, format, typecheck, Jest, builds, pod install) in tickets,
  ADRs or reports, nor whether the user ran them. Say the result once in chat. Documents hold
  findings only.

## Session permission

The runs below stay with the user unless granted. When a task needs any, ask once, before the
first, in a single multi-select question listing all four:

- Simulator or emulator: Argent e2e tests and Harness suites, with the example-app rebuild a run needs.
- Lint and typecheck: `bun run lint`, `bun run typecheck`.
- Jest: `bun run test`, which builds `lib/` first.
- Builds: `bun run build`, pod install, native iOS and Android builds.

A grant lasts this session only. State it in each subagent's prompt, because a subagent cannot
ask. For anything not granted, say which command to run, in chat only.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`AdrianCD101/react-native-nitro-file-manager`), worked with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Native work

Load these skills before you edit the files they cover:

- `build-nitro-modules`: a `*.nitro.ts` spec, `nitro.json`, or a native `Hybrid*` file.
- `api-design`: anything consumers call, so a spec or `src/types/`.
- `swift` and `swift-api-design-guidelines-skill`: Swift in `ios/`.
- `kotlin`: Kotlin in `android/`.
