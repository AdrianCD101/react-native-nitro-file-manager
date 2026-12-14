import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

const MODULE_MOCK_MESSAGE = "Inject a fake through a real seam instead of mocking a module.";

// Tests replace a dependency through a real seam, not by mocking its module.
const moduleMockBans = [
  { object: "jest", property: "mock", message: MODULE_MOCK_MESSAGE },
  { object: "jest", property: "doMock", message: MODULE_MOCK_MESSAGE },
  { object: "jest", property: "unstable_mockModule", message: MODULE_MOCK_MESSAGE },
  { object: "vi", property: "mock", message: MODULE_MOCK_MESSAGE },
  { object: "vi", property: "doMock", message: MODULE_MOCK_MESSAGE },
];

export default defineConfig({
  extends: [cloudflare],
  // Oxlint reads env and ignorePatterns from the root config only, not from extends.
  env: cloudflare.env,
  // extends brings the preset's plugins; this adds jest.
  plugins: ["jest"],
  settings: {
    react: {
      version: "19.3.0",
    },
  },
  globals: {
    __DEV__: "readonly",
  },
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    "lib/**",
    "example/ios/Pods/**",
    "example/android/build/**",
    "nitrogen/generated/**",
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
    // The docs site is a Next.js app with its own typecheck.
    "website/**",
  ],
  jsPlugins: [{ name: "local", specifier: "./tools/oxlint/local/index.ts" }],
  rules: {
    // Repository rules. The preset doesn't set them.
    "default-param-last": "error",
    "no-else-return": "error",
    "no-lonely-if": "error",
    "no-param-reassign": "error",
    "no-restricted-properties": [
      "error",
      {
        property: "toSorted",
        message:
          "Hermes has no toSorted before React Native 0.89, and this library supports any react-native version. Sort a copy: [...x].sort().",
      },
      {
        property: "toReversed",
        message:
          "Hermes has no toReversed before React Native 0.89, and this library supports any react-native version. Reverse a copy: [...x].reverse().",
      },
      {
        property: "toSpliced",
        message:
          "Hermes has no toSpliced before React Native 0.89, and this library supports any react-native version. Splice a copy: [...x].splice().",
      },
      ...moduleMockBans,
    ],
    "no-void": ["error", { allowAsStatement: true }],
    "prefer-template": "error",
    "react/invariant": "warn",
    "react/no-array-index-key": "error",
    "react/no-danger": "error",
    "react/no-deriving-state-in-effects": "error",
    "react/rule-suppression": "error",
    "react/self-closing-comp": "error",
    "react/todo": "error",
    "typescript/no-inferrable-types": "error",
    "typescript/prefer-enum-initializers": "error",
    "typescript/prefer-nullish-coalescing": ["error", { ignorePrimitives: { string: true } }],
    "typescript/require-await": "error",
    "unicorn/no-array-for-each": "error",
    // Stricter than the preset: a _ prefix exempts nothing, but rest-sibling drops may go unused.
    // The fix option is the preset's, so --fix still removes unused imports.
    "no-unused-vars": [
      "error",
      { ignoreRestSiblings: true, fix: { imports: "safe-fix", variables: "off" } },
    ],
    "prefer-arrow-callback": "error",
    // The preset's key for this rule, so this value replaces its allowMixedPromiseArrays option.
    "@typescript-eslint/await-thenable": "error",
    // Metro can't bundle top-level await, so React Native modules can't follow this rule.
    "unicorn/prefer-top-level-await": "off",
    // The preset turns categories off, so the correctness and suspicious rules are named here.
    "block-scoped-var": "error",
    "import/default": "error",
    "import/namespace": "error",
    "import/no-absolute-path": "error",
    "import/no-empty-named-blocks": "error",
    "import/no-named-as-default": "error",
    "no-caller": "error",
    "no-extend-native": "error",
    "no-iterator": "error",
    "no-new": "error",
    "no-shadow": "error",
    "no-unassigned-vars": "error",
    "no-unmodified-loop-condition": "error",
    "no-unneeded-ternary": "error",
    "no-useless-concat": "error",
    "no-useless-constructor": "error",
    "oxc/bad-array-method-on-arguments": "error",
    "oxc/bad-match-all-arg": "error",
    "oxc/erasing-op": "error",
    "oxc/no-async-endpoint-handlers": "error",
    "oxc/no-this-in-exported-function": "error",
    "oxc/only-used-in-recursion": "error",
    "react/capitalized-calls": "error",
    "react/exhaustive-effect-dependencies": "error",
    "react/forward-ref-uses-ref": "error",
    "react/hooks": "error",
    "react/iframe-missing-sandbox": "error",
    "react/memo-dependencies": "error",
    "react/no-did-mount-set-state": "error",
    "react/no-did-update-set-state": "error",
    "react/no-namespace": "error",
    "react/no-this-in-sfc": "error",
    "react/no-unsafe": "error",
    "react/no-unstable-nested-components": "error",
    "react/no-will-update-set-state": "error",
    "react/style-prop-object": "error",
    "react/void-use-memo": "error",
    "typescript/consistent-return": "error",
    "typescript/no-base-to-string": "error",
    "typescript/no-extraneous-class": "error",
    "typescript/no-generated-empty-object-type": "error",
    "typescript/no-implied-eval": "error",
    "typescript/no-meaningless-void-operator": "error",
    "typescript/no-redundant-type-constituents": "error",
    "typescript/no-this-alias": "error",
    "typescript/no-unnecessary-boolean-literal-compare": "error",
    "typescript/no-unnecessary-template-expression": "error",
    "typescript/no-unnecessary-type-arguments": "error",
    "typescript/no-unnecessary-type-conversion": "error",
    "typescript/no-unnecessary-type-parameters": "error",
    "typescript/no-unsafe-enum-assignment": "error",
    "typescript/no-unsafe-enum-comparison": "error",
    "typescript/no-useless-default-assignment": "error",
    "typescript/no-useless-empty-export": "error",
    "typescript/restrict-template-expressions": "error",
    "unicorn/no-accessor-recursion": "error",
    "unicorn/no-await-in-promise-methods": "error",
    "unicorn/no-confusing-array-with": "error",
    "unicorn/no-empty-file": "error",
    "unicorn/no-instanceof-builtins": "error",
    "unicorn/no-new-array": "error",
    "unicorn/no-single-promise-in-promise-methods": "error",
    "unicorn/no-thenable": "error",
    "unicorn/no-unnecessary-await": "error",
    "unicorn/no-useless-error-capture-stack-trace": "error",
    "unicorn/no-useless-fallback-in-spread": "error",
    "unicorn/no-useless-length-check": "error",
    "unicorn/prefer-add-event-listener": "error",
    "unicorn/prefer-string-starts-ends-with": "error",
    "unicorn/require-module-specifiers": "error",
    "unicorn/require-post-message-target-origin": "error",
    "oxc/no-accumulating-spread": "error",
    // Catch clauses may name the error `cause`, this repo's convention.
    "unicorn/catch-error-name": ["error", { ignore: ["^cause$"] }],
    // Consumers narrow File and Directory with `instanceof`, as src/ does for its own types.
    "@nkzw/no-instanceof": "off",
  },
  overrides: [
    {
      files: ["example/__tests__/**", "jest/**"],
      env: {
        jest: true,
      },
      rules: {
        "jest/no-focused-tests": "error",
        "jest/no-disabled-tests": "error",
        "jest/valid-expect": "error",
        "jest/no-standalone-expect": "error",
        "jest/no-identical-title": "error",
        "jest/no-conditional-expect": "error",
        "jest/expect-expect": "error",
        "jest/no-commented-out-tests": "error",
        "jest/no-export": "error",
        "jest/prefer-snapshot-hint": "error",
        "jest/require-to-throw-message": "error",
        "jest/valid-describe-callback": "error",
        "jest/valid-expect-in-promise": "error",
        "jest/valid-title": "error",
      },
    },
    {
      // The preset relaxes these in tests. They stay on, so tests are typed as strictly as src.
      files: [
        "**/*.{test,spec,integration,e2e}.{ts,tsx,mts,cts}",
        "**/__tests__/**/*.{ts,tsx,mts,cts}",
      ],
      rules: {
        "typescript/no-explicit-any": "error",
        "typescript/no-unsafe-argument": "error",
        "typescript/no-unsafe-assignment": "error",
        "typescript/no-unsafe-member-access": "error",
      },
    },
    {
      // Hermes has no Node globals, but the preset's node env defines them, so they're named here.
      files: ["src/**", "example/src/**", "example/index.js"],
      rules: {
        "no-restricted-globals": [
          "error",
          { name: "Buffer", message: "Hermes has no Buffer. Use ArrayBuffer or Uint8Array." },
          { name: "__dirname", message: "A Metro bundle has no __dirname at runtime." },
          { name: "__filename", message: "A Metro bundle has no __filename at runtime." },
        ],
      },
    },
    {
      // Jest runs these in Node, which has toSorted, toReversed and toSpliced. Mocks stay banned.
      files: ["example/__tests__/unit/**"],
      rules: {
        "no-restricted-properties": ["error", ...moduleMockBans],
      },
    },
    {
      // jest/setup.cjs registers the published mock for consumers, and mock.test.cjs checks that
      // the mock never imports Nitro. Both mock a module, and Jest runs them in Node.
      files: ["jest/**", "example/__tests__/unit/mock.test.cjs"],
      rules: {
        "no-restricted-properties": "off",
      },
    },
    {
      files: ["example/__tests__/**", "example/harness.setup.js"],
      rules: {
        "local/harness-ascii-source": "error",
        "local/harness-platform-files": "error",
      },
    },
    {
      files: ["example/__tests__/unit/**"],
      rules: {
        "local/harness-ascii-source": "off",
      },
    },
    {
      // CommonJS on purpose: the tooling and consumers' Jest load these with require.
      files: ["**/*.cjs", "**/*.config.js"],
      rules: {
        "typescript/no-require-imports": "off",
      },
    },
    {
      // Printing is the output: Argent scripts report checks, and Harness suites log timings.
      files: [".argent/scripts/**", "example/__tests__/**"],
      rules: {
        "no-console": "off",
      },
    },
    {
      // Repository scripts run in Node and report through the console.
      files: ["scripts/**"],
      rules: {
        "no-console": "off",
      },
    },
    {
      // nitrogen reads a spec interface by name, and it stays empty until its first method.
      files: ["**/*.nitro.ts"],
      rules: {
        "typescript/no-empty-object-type": ["error", { allowInterfaces: "with-single-extends" }],
      },
    },
    {
      // React Native drops an async onPress's promise, so each handler catches its own rejections.
      files: ["**/*.tsx"],
      rules: {
        "typescript/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      },
    },
    {
      // These screens prepare fixtures on mount through their buttons' runner; splitting that out
      // would change QA driver timing for no visible gain.
      files: [
        "example/src/gallery/sections/GalleryBackendSection.tsx",
        "example/src/gallery/sections/GalleryPermissionSection.tsx",
        "example/src/gallery/sections/GallerySourceLifetimeSection.tsx",
        "example/src/sharing/SharingLifecycleChecksScreen.tsx",
        "example/src/sharing/SharingOpenExternalChecksScreen.tsx",
      ],
      rules: {
        "react/set-state-in-effect": "off",
      },
    },
    {
      // Read-only snapshots replaced whole, with stateless rows: a row's position is its identity.
      files: [
        "example/src/picker/GrantKillScreen.tsx",
        "example/src/picker/ProcessDeathScreen.tsx",
        "example/src/picker/ResultRows.tsx",
        "example/src/sharing/SharingRecoveryChecksScreen.tsx",
      ],
      rules: {
        "react/no-array-index-key": "off",
      },
    },
    {
      // Mock methods stay async so a failed precondition rejects, as the native method does.
      files: ["src/mock/**"],
      rules: {
        "typescript/require-await": "off",
      },
    },
    {
      // Stubs for async native methods are async, like the methods they replace.
      files: ["example/__tests__/unit/**"],
      rules: {
        "typescript/require-await": "off",
      },
    },
    {
      // Type tests construct objects only to check signatures, and void members that must not
      // exist under @ts-expect-error, which tsrs 7.1.0-beta.tsrs5 reports as meaningless.
      files: ["tests/types/**"],
      rules: {
        "no-new": "off",
        "typescript/no-meaningless-void-operator": "off",
      },
    },
    {
      // The empty export makes this published declaration file a module.
      files: ["jest/setup.d.ts", "jest/setup.d.cts"],
      rules: {
        "unicorn/require-module-specifiers": "off",
      },
    },
    {
      // The example app doesn't run React Compiler, whose rules flag try/finally in driver screens.
      files: ["example/**"],
      rules: {
        "react/todo": "off",
        "react/invariant": "off",
      },
    },
    {
      // Driver screens log cleanup failures after unmount, when no row is left to show them.
      files: ["example/src/**"],
      rules: {
        "no-console": ["error", { allow: ["warn", "error"] }],
      },
    },
  ],
});
