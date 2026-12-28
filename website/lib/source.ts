import { llms, loader } from "fumadocs-core/source";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

import { basePath, docsRoute } from "./shared";

const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: pageSchema,
  },
  meta: {
    schema: metaSchema,
  },
});

export const source = loader({
  baseUrl: docsRoute,
  source: docs.toFumadocsSource(),
  plugins: [],
});

export const docsLlms = llms(source, {
  // Next adds no base path to text files, so both renderers add it.
  renderPage: async (page) => {
    const text = await page.data.getText("processed");
    const linked = text.replaceAll(`](${docsRoute}`, `](${basePath}${docsRoute}`);
    return `# ${page.data.title} (${basePath}${page.url})\n\n${linked}`;
  },
  // Link to the files under `/llms.mdx`.
  renderUrl: (item) =>
    /^\/.*\.(md|txt)$/.test(item.url) ? `${basePath}/llms.mdx${item.url}` : item.url,
});
