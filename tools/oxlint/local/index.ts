import { eslintCompatPlugin } from "@oxlint/plugins";

import { harnessAsciiSourceRule } from "./rules/harness-ascii-source.ts";
import { harnessPlatformFilesRule } from "./rules/harness-platform-files.ts";

/** Repo-local Oxlint rules. `anti-slop/` is vendored from upstream. */
const localPlugin = eslintCompatPlugin({
  meta: { name: "local" },
  rules: {
    "harness-ascii-source": harnessAsciiSourceRule,
    "harness-platform-files": harnessPlatformFilesRule,
  },
});

export default localPlugin;
