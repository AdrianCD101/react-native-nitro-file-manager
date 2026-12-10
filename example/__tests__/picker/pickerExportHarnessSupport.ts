import { Platform } from "react-native";
import { afterAll, beforeAll, beforeEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { AUTHORITY, BACKING } from "./pickerHarnessSupport";

export const OUT = `${FileSystem.cacheDirectory}harness-export-out/`;

const ROOT_NAME = "harness-export";

const ROOT = `${FileSystem.cacheDirectory}${ROOT_NAME}/`;

export function destinationUri(name: string): string {
  if (Platform.OS === "android") {
    return `content://${AUTHORITY}/tree/root/document/${encodeURIComponent(`root/export/${name}`)}`;
  }

  return `${OUT}${name}`;
}

export function backingFile(name: string): File {
  return FileSystem.file(Platform.OS === "android" ? `${BACKING}export/${name}` : `${OUT}${name}`);
}

/** Registers the suite's export-root hooks; call once inside a `describe`. */
export function setupExportRoot(): Directory {
  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    PickerTestHooks.reset();
  });

  afterAll(() => {
    PickerTestHooks.reset();
  });

  return setupCacheRoot(ROOT_NAME);
}

/** Registers per-test hooks that empty the export root and `out`; call once in a `describe`. */
export function setupScriptedDestinations() {
  const root = FileSystem.directory(ROOT);
  const out = FileSystem.directory(Platform.OS === "android" ? `${BACKING}export/` : OUT);
  const staging = FileSystem.directory(PickerTestHooks.importStagingDirectory);

  beforeEach(async () => {
    PickerTestHooks.reset();
    await root.remove({ idempotent: true });
    root.create();
    await out.remove({ idempotent: true });
    // The provider root may not exist when this suite runs before any SAF tests.
    out.create({ intermediates: true });
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await root.remove({ idempotent: true });
    await out.remove({ idempotent: true });
  });

  return { root, out, staging };
}
