import { defineRule } from "@oxlint/plugins";

/** Any character that is not printable ASCII, a tab or a newline. */
const RAW_CHARACTER = /[^\t\n\r\u0020-\u007e]/gu;

/** A raw non-ASCII character or NUL breaks the Harness module fetch. Use escapes. */
export const harnessAsciiSourceRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require ASCII-only Harness sources; spell other characters as escapes.",
    },
    messages: {
      raw: "Raw character U+{{code}} in a Harness source: write it as a `\\u` escape. A raw non-ASCII character or NUL breaks the module fetch.",
    },
  },
  createOnce(context) {
    return {
      Program() {
        const { sourceCode } = context;

        for (const match of sourceCode.text.matchAll(RAW_CHARACTER)) {
          const code = (match[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
          const loc = sourceCode.getLocFromIndex(match.index);
          context.report({ loc, messageId: "raw", data: { code } });
        }
      },
    };
  },
});
