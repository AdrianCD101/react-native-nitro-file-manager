// Lists what a packed tarball holds of the test hooks, which compile only into the example app and
// never ship (ADR-0037). Nitrogen's generated hook specs under nitrogen/generated/ do ship, and no
// pattern here matches them: their names end in `TestHooksSpec`.
import { spawnSync } from "node:child_process";

const TEST_HOOK_FILES = [
  // The hooks' home: native classes and helpers, registration files, specs and the testing module.
  /^test-hooks\//,
  // A hook implementation, wherever it lands.
  /(^|\/)Hybrid\w+TestHooks\.(swift|kt)$/,
  // A hook spec, as source or as built declarations.
  /(^|\/)\w+TestHooks\.nitro\.[^/]+$/,
  // The testing module, as source or as built output.
  /^(src|lib)\/(.+\/)?testing\.[^/]+$/,
  // The hand-written registration files.
  /(^|\/)NitroFileManagerTestHooks\w*\.[^/]+$/,
];

const tar = (args) => {
  const { status, stdout, error } = spawnSync("tar", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  if (error) {
    throw error;
  }

  if (status !== 0) {
    throw new Error(`tar ${args.join(" ")} exited with ${status}`);
  }

  return stdout;
};

/** Each tarball path, and each `nitro.json` autolinking entry, that belongs to the test hooks. */
export const findShippedTestHooks = (tarball) => {
  const files = tar(["-tzf", tarball])
    .split("\n")
    .filter(Boolean)
    .map((entry) => entry.replace(/^package\//, ""))
    .filter((entry) => TEST_HOOK_FILES.some((pattern) => pattern.test(entry)));

  const { autolinking = {} } = JSON.parse(tar(["-xzOf", tarball, "package/nitro.json"]));

  const autolinked = Object.keys(autolinking)
    .filter((name) => name.endsWith("TestHooks"))
    .map((name) => `nitro.json autolinks ${name}`);

  return [...files, ...autolinked];
};
