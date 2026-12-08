# Usage docs live on a docs site

The usage docs moved from the README to a [Fumadocs](https://fumadocs.dev) site in `website/`, a
static Next.js export deployed to GitHub Pages at
https://adriancd101.github.io/react-native-nitro-file-manager/ (decided 2026-12-08). The README had
grown to about 1,900 lines, one page a reader could only search. It keeps the introduction,
Requirements, Installation and Quick start, because npm shows it as the package page, and links
every page of the site.

## Considered options

- **Keep one README.** No build and nothing to deploy, but every new feature makes the one page
  longer, and npm shows it whole.
- **Markdown pages under `docs/`, read on GitHub.** No build either, but no search and no sidebar,
  and `docs/` already holds the ADRs and the agent docs.
- **Another site generator, such as Starlight or VitePress.** Either would serve. Fumadocs was
  picked for the look of the shadcn/ui docs, and its static export runs search in the browser,
  which GitHub Pages needs.

## Consequences

- `website/` is a Bun project with its own lockfile, outside the root `workspaces`. Next and React
  DOM stay out of the React Native dependency tree, and the library's CI does not install them.
- Oxlint skips `website/`: the root rules are for the library and the example app. Oxfmt formats it.
- Requirements, Installation and Quick start are on the site and in the README. A change to them is
  made in both.
- ADR-0018, ADR-0039 and ADR-0040 say "the README" for docs that are now on the site.
- The site lives under a base path. Next adds it to links, not to plain fetches, and Fumadocs adds
  it only under Vite, so the search index and the markdown copy prefix it themselves.
- GitHub Pages must have its source set to GitHub Actions, once, before the first deploy.

## Proof

- The docs workflow typechecks and builds the site for every pull request that touches `website/`,
  and deploys it from `main` (`.github/workflows/docs.yml`).
- Untested: search, markdown copy and the links between pages under the base path on the deployed
  site.
