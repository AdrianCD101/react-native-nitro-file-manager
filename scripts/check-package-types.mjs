// Packs the package as a publish would, then checks that it holds none of the test hooks
// (ADR-0037) and that every entry point in the `exports` map resolves to matching types under each
// TypeScript module resolution (ADR-0033). Needs lib/.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { findShippedTestHooks } from "./find-shipped-test-hooks.mjs";

const root = path.join(import.meta.dirname, "..");

const attw = path.join(root, "node_modules", ".bin", "attw");

const directory = mkdtempSync(path.join(tmpdir(), "nitro-file-manager-pack-"));

const tarball = path.join(directory, "package.tgz");

const succeeds = (command, args, stdout) => {
  const { status, error } = spawnSync(command, args, {
    cwd: root,
    stdio: ["ignore", stdout, "inherit"],
  });

  if (error) {
    throw error;
  }

  return status === 0;
};

try {
  const packed = succeeds(
    "bun",
    ["pm", "pack", "--ignore-scripts", "--quiet", "--filename", tarball],
    "ignore",
  );

  if (packed) {
    const shipped = findShippedTestHooks(tarball);

    if (shipped.length > 0) {
      console.error(
        `The package ships test hooks, which only the example app compiles (ADR-0037):\n${shipped
          .map((entry) => `  ${entry}`)
          .join("\n")}`,
      );
      process.exitCode = 1;
    }
  }

  if (!packed || !succeeds(attw, [tarball], "inherit")) {
    process.exitCode = 1;
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
