# Entry points are named in an exports map

`package.json` sets `"type": "module"` with an explicit `exports` map (`.`, `./mock`, `./jest/setup`, `./package.json`), and `bob` builds with `esm` enabled so ES module imports carry file extensions and TypeScript emits matching `import` and `require` declarations. Declaring the module type and subpaths explicitly lets Node, TypeScript (`nodenext`), and bundlers resolve every public entry point cleanly while keeping internal paths (`src/`, `lib/`, `test-hooks/`) off the public surface (ADR-0037).

## Consequences

- **No `react-native` condition in `exports`:** `@react-native/jest-preset` and `@react-native/typescript-config` assert that condition, which would route consumers' Jest and `tsc` into `src/`; Metro reading `exports` bundles `lib/module`, while the top-level `"react-native"` field still directs older Metro to `src/`.
- **Matching dual conditions on `./mock`:** exposing both `import` and `require` conditions ensures `createMockFile()` and `createMockDirectory()` resolve against the same declaration set as the root's `File` and `Directory`.
- **CommonJS Jest setup (`jest/setup.cjs` / `jest/setup.d.cts`):** required under `"type": "module"` because Jest loads `setupFiles` with `require`; consumers still reference `react-native-nitro-file-manager/jest/setup`.
- **Jest native ESM mocking:** `jest/setup.cjs` also registers `jest.unstable_mockModule` for both the root and `./mock` against the single CommonJS mock so ESM `import` does not load Nitro or split mock state.
- **Legacy `node10` declarations:** `mock.d.ts` and `jest/setup.d.ts` stay for TypeScript `node10` resolution, which ignores `exports`.
- **`.cjs` root configs:** root CommonJS config files (such as `babel.config.cjs`) use `.cjs`, while `example/` keeps an untyped `package.json` so its `.js` configs stay CommonJS.

## Proof

- `bun run lint:package` packs the tarball and verifies every `exports` entry point resolves to matching types across TypeScript module-resolution modes (`scripts/check-package-types.mjs`).
- Type tests assign `createMockFile()` and `createMockDirectory()` from `./mock` (`import` declarations) to the root's `File` and `Directory` (`tests/types/public-api.ts`).
- Untested: Jest native ESM mode in a packed consumer seeing shared mock state across root and `./mock` (only the CommonJS consumer runs in `example/__tests__/unit/mock.test.cjs`), and which build a consumer's Metro selects (the example app aliases the root to `src/` in `example/babel.config.js`).
