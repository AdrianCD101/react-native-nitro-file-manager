# Docs site

The library's usage docs, built with [Fumadocs](https://fumadocs.dev) on Next.js as a static
export and deployed to GitHub Pages by `.github/workflows/docs.yml`. It is its own Bun project with
its own lockfile, outside the root workspaces: run `bun install` here, not at the root.

- Pages are `content/docs/*.mdx`. The sidebar order and its section labels are `content/docs/meta.json`.
- Link to another page as `/docs/<page>#<heading-slug>`. Next adds the base path.
- Plain fetches do not get the base path. Prefix them with `basePath` from `lib/shared.ts`.
- MDX parses `<` and `{` outside code as JSX. Keep them in code spans or fences.
- The README keeps Requirements, Installation and Quick start for the npm page. Edit them in both places.

Fumadocs' APIs may differ from your training data. Check its docs:

- Writing pages: https://fumadocs.dev/docs/next/markdown.md
- Organizing pages and folders: https://fumadocs.dev/docs/next/page-conventions.md
- Customizing the UI: https://fumadocs.dev/docs/next/guides/customize-ui.md
- Theme and colors: https://fumadocs.dev/docs/ui/theme.md
- Every docs page: https://fumadocs.dev/llms.txt
