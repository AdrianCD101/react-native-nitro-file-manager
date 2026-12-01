import { Platform } from "react-native";
import { afterAll, beforeEach, expect } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

/**
 * Shared helpers for the picker Harness suites that bypass the chooser with
 * `PickerTestHooks.scriptNextSelection`. Android scripts documents of the
 * example's own `HarnessDocumentsProvider`; iOS scripts `file://` URLs of the
 * same backing directory. Source only ASCII: non-ASCII names use escapes.
 */
export const AUTHORITY = "com.nitrofilemanagerexample.documents";

/** An object with a Directory's shape that this library did not create. */
export function foreignDirectory(): Directory {
  // SAFETY: deliberately forged; callers check the library rejects a Directory it didn't create.
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- a forgery, not a clone: parsing yields an untyped object
  const forged = JSON.parse(
    JSON.stringify({ uri: FileSystem.cacheDirectory, isDirectory: true }),
  ) as Directory;

  return forged;
}

export const BACKING = `${FileSystem.cacheDirectory}harness-saf/`;

export const IS_ANDROID = Platform.OS === "android";

/** How a scripted selection spells a seeded file (a path below the backing directory). */
export function sourceUri(relativePath: string): string {
  if (IS_ANDROID) {
    return `content://${AUTHORITY}/tree/root/document/${encodeURIComponent(`root/${relativePath}`)}`;
  }

  return `${BACKING}${relativePath.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * Picks one seeded file in place through a scripted selection that carries a persistable
 * grant, so on Android the app holds the provider tree's grant once the pick returns.
 */
export async function pickGranted(relativePath: string): Promise<File> {
  PickerTestHooks.scriptNextSelection([sourceUri(relativePath)], true);
  const file = await Picker.pickFile({ mode: "open" });

  if (file === undefined) {
    throw new Error("expected a picked file");
  }

  return file;
}

/** Sorted child names, or none when the directory does not exist. */
export async function names(directory: Directory): Promise<Array<string>> {
  if (!directory.exists) {
    return [];
  }

  return (await directory.list()).map((entry) => entry.basename).sort();
}

/**
 * Published entries that are not in `before`. Every import first sweeps empty folders that
 * earlier tests left behind, so an entry in `before` may be gone; only additions count.
 */
export async function newlyPublished(
  published: Directory,
  before: ReadonlyArray<string>,
): Promise<Array<string>> {
  return (await names(published)).filter((name) => !before.includes(name));
}

/** Expects that nothing was published since `before` (see `newlyPublished`). */
export async function expectNothingPublished(
  published: Directory,
  before: ReadonlyArray<string>,
): Promise<void> {
  expect(await newlyPublished(published, before)).toEqual([]);
}

/** The bytes of a minimal PNG signature followed by an IHDR-like tail. */
export function pngBytes(): ArrayBuffer {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]).buffer;
}

export function directories() {
  return {
    backing: FileSystem.createDirectory(BACKING),
    staging: FileSystem.createDirectory(PickerTestHooks.importStagingDirectory),
    published: FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory),
  };
}

/**
 * Registers hooks in the calling suite that reset the picker test hooks and give each test an
 * empty backing directory, and that clean both up after the suite. Call it once inside a
 * `describe`.
 */
export function setupBacking(): ReturnType<typeof directories> {
  const fixture = directories();

  beforeEach(async () => {
    PickerTestHooks.reset();
    await fixture.backing.remove({ idempotent: true });
    fixture.backing.create();
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await fixture.backing.remove({ idempotent: true });
  });

  return fixture;
}

/** Imports one seeded file through a scripted, unfiltered `pickFile`. */
export async function importOne(name: string): Promise<File> {
  PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
  const file = await Picker.pickFile();

  if (file === undefined) {
    throw new Error("expected an imported file");
  }

  return file;
}

/** Expects the native request and presentation counters to read these values; reset zeroes them. */
export function expectCounters(requests: number, presentations: number): void {
  expect(PickerTestHooks.nativeRequestsStarted).toBe(requests);
  expect(PickerTestHooks.presentationsStarted).toBe(presentations);
}

/** Remove a published copy together with its request folder. */
export async function discard(copy: File): Promise<void> {
  const root = PickerTestHooks.importPublishedDirectory;
  expect(copy.uri.startsWith(root)).toBe(true);
  const request = copy.uri.slice(root.length).split("/")[0];
  await FileSystem.createDirectory(`${root}${request}/`).remove({ idempotent: true });
}

/**
 * How a scripted selection spells a seeded directory: an Android tree rooted at the
 * sub-directory (as a chooser returns it) or an iOS `file://` directory URL.
 */
export function directoryUri(relativePath: string): string {
  if (IS_ANDROID) {
    return `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${relativePath}`)}`;
  }

  return `${BACKING}${relativePath.split("/").map(encodeURIComponent).join("/")}/`;
}
