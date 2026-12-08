import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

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
    "tools/oxlint/anti-slop/**",
    // The docs site is a Next.js app with its own typecheck (ADR-0045).
    "website/**",
  ],
  jsPlugins: [
    // Vendored from dmmulroy/anti-slop; see tools/oxlint/anti-slop/UPSTREAM.md.
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    { name: "local", specifier: "./tools/oxlint/local/index.ts" },
  ],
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
    // Stricter than the preset, which lets unused arguments, named function callbacks and await on
    // an array of promises mixed with values through. A _ prefix doesn't exempt a name, but
    // properties dropped with a rest sibling ({ a, ...rest }) may go unused. The fix option is the
    // preset's, so --fix still removes unused imports.
    "no-unused-vars": [
      "error",
      { ignoreRestSiblings: true, fix: { imports: "safe-fix", variables: "off" } },
    ],
    "prefer-arrow-callback": "error",
    // The preset's key for this rule, so this value replaces its allowMixedPromiseArrays option.
    "@typescript-eslint/await-thenable": "error",
    // Metro can't bundle top-level await, so React Native modules can't follow this rule.
    "unicorn/prefer-top-level-await": "off",
    // oxlint's correctness and suspicious categories. The preset turns categories off, so the
    // rules are named here to keep those checks.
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
    // anti-slop/no-unknown-parameters allows `unknown` only on a parameter named `cause`, so
    // rejection callbacks are `(cause: unknown) => …`; catch clauses may use the same name.
    "unicorn/catch-error-name": ["error", { ignore: ["^cause$"] }],
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
    // File and Directory are classes, and the README tells consumers to narrow with `instanceof`.
    // src/ also tells its own ListedEntry apart and checks ArrayBuffer chunks this way.
    "@nkzw/no-instanceof": "off",
    // A narrowing assertion is allowed when a SAFETY comment proves it; see
    // anti-slop/require-safety-comment-for-type-assertion. The ones left read hidden native slots
    // and downcast Nitro base specs, which TypeScript can't check.
    "typescript/no-unsafe-type-assertion": "off",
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
      // This code runs on Hermes, and React Native doesn't provide these Node globals. The
      // preset's node env defines them and turns no-undef off for TypeScript, so they're named here.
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
      // Jest runs these in Node, which has toSorted, toReversed and toSpliced.
      files: ["jest/**", "example/__tests__/unit/**"],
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
      files: ["jest/**", "example/__tests__/unit/mock.test.cjs"],
      rules: {
        "anti-slop/no-module-mocking": "off",
      },
    },
    {
      // CommonJS on purpose: Babel, Metro, Jest and the React Native CLI load these with require,
      // and the published mock and Jest setup are CommonJS for consumers' Jest.
      files: ["**/*.cjs", "**/*.config.js"],
      rules: {
        "typescript/no-require-imports": "off",
      },
    },
    {
      // Printing is the output: Argent scripts report what they checked, and Harness suites log
      // timings that the run's output keeps.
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
      // A Nitro spec declares each HybridObject's or HybridView's methods as an interface that
      // extends a Nitro base type, and nitrogen reads that interface by name. It stays empty until
      // its first method is added.
      files: ["**/*.nitro.ts"],
      rules: {
        "typescript/no-empty-object-type": ["error", { allowInterfaces: "with-single-extends" }],
      },
    },
    {
      // React Native drops the promise an async onPress returns, so each handler catches its own
      // rejections; usePickerRunner's run() does. The preset README suggests this for JSX.
      files: ["**/*.tsx"],
      rules: {
        "typescript/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      },
    },
    {
      // These driver screens prepare their fixture on mount through the same runner their buttons
      // use, and the runner shows its running state at once. Splitting the mount path out would
      // change QA driver timing for no visible gain.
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
      // These screens render read-only snapshots that are replaced whole and never reordered, and
      // their rows hold no state, so a row's position is its identity.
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
      // The published Jest mock's async methods stay async, so a failed precondition (an aborted
      // signal, an unconfigured method) rejects as the native method does instead of throwing.
      files: ["src/mock/**"],
      rules: {
        "typescript/require-await": "off",
      },
    },
    {
      // Unit-test stubs stand in for async native methods and are written as async functions,
      // like the methods they replace.
      files: ["example/__tests__/unit/**"],
      rules: {
        "typescript/require-await": "off",
      },
    },
    {
      // Type tests construct objects only to check that the constructor signatures compile, and
      // name members that must not exist, each under @ts-expect-error. From tsrs
      // 7.1.0-beta.tsrs5, the type-aware backend reports the void on those names as meaningless.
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
      // The example app doesn't run React Compiler. These rules report code the compiler can't
      // compile yet, such as try/finally in the driver screens.
      files: ["example/**"],
      rules: {
        "react/todo": "off",
        "react/invariant": "off",
      },
    },
    {
      // Driver screens log cleanup failures that happen after unmount, when no row is left to show them.
      files: ["example/src/**"],
      rules: {
        "no-console": ["error", { allow: ["warn", "error"] }],
      },
    },
  ],
});
