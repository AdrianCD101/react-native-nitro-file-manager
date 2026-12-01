# Vendored anti-slop Oxlint plugin

Source: [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop), path
`skills/install-anti-slop/assets/anti-slop`, commit `d2a9aea3b896ffcb291a85f2c1301aa2543ad8c8`
(2026-09-14, "feat: keep consecutive single-line bindings grouped in require-readable-spacing").

First installed 2026-09-14 via the `install-anti-slop` skill, from a bundle that shipped no
revision identifier. Updated to `d2a9aea` on 2026-11-24. That update changed three files:
`rules/require-readable-spacing.ts`, `vendor/eslint-stylistic/padding-line-between-statements.ts`
and `vendor/eslint-stylistic/UPSTREAM.md`.

Verification: the git tree hash of this directory, less the local additions below, is
`54b50f11bed7f52ca1948f8802f4df591644762f`, which equals
`d2a9aea:skills/install-anti-slop/assets/anti-slop`. To recover the pristine base for a
three-way merge, run `git archive d2a9aea skills/install-anti-slop/assets/anti-slop` in a clone
of the upstream repo.

## Installed paths

- `tools/oxlint/anti-slop/index.ts` — generic plugin, registered in `oxlint.config.ts` as `anti-slop`.
- `tools/oxlint/anti-slop/effect/index.ts` — Effect plugin, copied but **not registered**
  (this repository has no direct `effect` dependency).
- `tools/oxlint/anti-slop/vendor/eslint-stylistic/` — vendored `padding-line-between-statements`
  with its own `LICENSE` and `UPSTREAM.md`.

## Dependencies

- `oxlint` `^1.94.0` and `@oxlint/plugins` `^1.94.0`. Keep the two on the same version.

## Intentional deviations

Only the six rules that `@cloudflare/oxlint-config` does not already provide are enabled
from this plugin: `anti-slop/no-module-mocking`, `anti-slop/no-runtime-typeof`, `anti-slop/no-shape-in-symbol-names`, `anti-slop/no-unknown-parameters`, `anti-slop/require-readable-spacing`, `anti-slop/require-safety-comment-for-type-assertion`. The other twelve
generic rules ship in `@nkzw/oxlint-config` (a dependency of the Cloudflare preset) as
`quality/*`, adapted from the same upstream commit, and enabling both copies would report every
finding twice. `oxc/no-accumulating-spread` stays enabled. The plugin directory is excluded from linting and formatting via
`ignorePatterns`.

## Local additions

- `UPSTREAM.md`: this record.
- `tools/oxlint/anti-slop/package.json` (`{ "type": "module" }`) — not upstream. Marks the
  vendored ESM entry files as modules so Node stops emitting `MODULE_TYPELESS_PACKAGE_JSON`
  when oxlint loads the plugin. Re-create it after an upstream refresh if the installer
  overwrites the directory.
- `tools/oxlint/anti-slop/LICENSE` — upstream's root MIT licence. The skill bundle doesn't ship
  it, but it covers this plugin's code and `RULES.md`.
- `tools/oxlint/anti-slop/RULES.md` — the "Rules" and "Violation examples" sections of
  upstream's `README.md`, which explain what each rule allows and which options it takes.
  Re-copy both sections on every update.
