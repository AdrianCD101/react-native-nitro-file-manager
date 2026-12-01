import { Platform } from "react-native";
import { afterAll, beforeAll, beforeEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { AUTHORITY, BACKING } from "./pickerHarnessSupport";

/**
 * Shared fixtures for the `Picker.exportFile` Harness suites: `pickerExport.harness.ts` and its
 * `.android.` platform file. On Android a scripted destination is a document of the example's
 * own `HarnessDocumentsProvider`; on iOS it is a `file://` URL under cache. Source only ASCII.
 */
export const OUT = `${FileSystem.cacheDirectory}harness-export-out/`;

const ROOT_NAME = "harness-export";

const ROOT = `${FileSystem.cacheDirectory}${ROOT_NAME}/`;

/** The URI a scripted export result spells the destination with, per platform. */
export function destinationUri(name: string): string {
  if (Platform.OS === "android") {
    return `content://${AUTHORITY}/tree/root/document/${encodeURIComponent(`root/export/${name}`)}`;
  }

  return `${OUT}${name}`;
}

/** Where the scripted destination's bytes actually land, for independent read-back. */
export function backingFile(name: string): File {
  return FileSystem.createFile(
    Platform.OS === "android" ? `${BACKING}export/${name}` : `${OUT}${name}`,
  );
}

/**
 * Registers hooks in the calling suite that reset the picker test hooks and create an empty
 * export root once before the suite, and remove it afterwards. Call it once inside a `describe`.
 */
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

/**
 * Registers hooks in the calling suite that, before each test, reset the picker test hooks and
 * empty the export root and the scripted destination folder `out`, and that remove both after
 * the suite. Call it once inside a `describe`.
 */
export function setupScriptedDestinations() {
  const root = FileSystem.createDirectory(ROOT);
  const out = FileSystem.createDirectory(Platform.OS === "android" ? `${BACKING}export/` : OUT);
  const staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);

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
