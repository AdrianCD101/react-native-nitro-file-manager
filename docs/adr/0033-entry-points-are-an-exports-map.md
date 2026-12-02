# Entry points are named in an exports map

`package.json` is `"type": "module"` and names the package's entry points in an `exports` map: the root, `/mock`, `/jest/setup` and `/package.json` (decided 2026-11-26). bob builds with `esm` on, so the ES module build's imports carry their extensions, and the type declarations come in two sets, one for `import` and one for `require`. This reverses a "no `exports` map for now" decision made earlier the same day.

We chose this because a package that names no type leaves each tool to guess. Node took `oxlint.config.ts` for CommonJS, failed, read it again as an ES module and warned on every lint run. And a check of the packed tarball found that TypeScript under `nodenext`, in an ESM-format file, could not resolve `/mock` or `/jest/setup` at all (TS2307), because nothing told it where they were. bob does not support `"type": "module"` without `esm`. And under a module package the root `.js` shims would be ES modules, so `/mock` and `/jest/setup` keep their names only through the map.

That earlier decision held back for two reasons. Both are met:

- **The map redefines the public surface.** It does, on purpose: a resolver that reads `exports` no longer reaches any other file, such as `/src/...` or `/lib/...`. The package has no release yet, so nothing depends on those paths.
- **Metro resolved the example's `src/testing` imports through the package.** The test hooks stay out of the map, since they are for this repo's Harness suites and QA drivers only. The example's Babel alias sends `react-native-nitro-file-manager/src/testing` to source, as it already sends the root.

## Consequences

- **No `react-native` condition.** `@react-native/jest-preset` and `@react-native/typescript-config` assert that condition as Metro does, so it would send a consumer's Jest and tsc to `src`. Without it, a Metro that reads `exports` bundles `lib/module`; the `react-native` field still sends an older Metro to `src`.
- **`/mock` has both conditions, like the root.** With both entries on the same condition, the mock's declarations come from the same set as the root's, and `createMockFile()` from `/mock` is assignable to the root's `File` type.
- **The Jest setup is `jest/setup.cjs`**, with `jest/setup.d.cts` beside it, because a `.js` file under a module package is an ES module and Jest loads `setupFiles` with `require`. Consumers still write `react-native-nitro-file-manager/jest/setup`. The root `mock.js` is gone: the map points `/mock` at the builds.
- **The setup also registers the mock for Jest's native ES module mode.** There `import` takes the root from `lib/module`, which `jest.mock` does not reach, so the setup sends both the root and `/mock` to the one CommonJS mock with `jest.unstable_mockModule`. Otherwise the root would load Nitro, and the two names would hold separate mock state.
- **`mock.d.ts` and `jest/setup.d.ts` stay** for TypeScript's `node10` resolution, which does not read the map.
- **CommonJS config files are `.cjs`** at the root, as `babel.config.cjs` is. The example has its own `package.json` with no type, so its `.js` config files stay CommonJS.

## Proof

- `bun run lint:package` builds and packs the package, then checks that every entry point in the `exports` map resolves to matching types under each TypeScript module resolution (`scripts/check-package-types.mjs`).
- The public-API type test assigns `createMockFile()` and `createMockDirectory()` from the mock's `import` declarations to the root's `File` and `Directory` types (`tests/types/public-api.ts`).
- Untested: Jest's native ES module mode in a packed consumer that imports the root and `/mock` and sees one mock state. Jest runs only the CommonJS consumer (`example/__tests__/unit/mock.test.cjs`).
- Untested: which build a consumer's Metro bundles. The example's Babel alias sends the root to `src` (`example/babel.config.js`).
