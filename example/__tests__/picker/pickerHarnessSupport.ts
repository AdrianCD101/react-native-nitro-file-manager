import { Platform } from "react-native";
import { afterAll, beforeEach, expect } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

export const AUTHORITY = "com.nitrofilemanagerexample.documents";

export function foreignDirectory(): Directory {
  // Deliberately forged; callers check the library rejects a Directory it didn't create. A forgery,
  // not a clone: parsing yields an untyped object.
  // oxlint-disable-next-line unicorn/prefer-structured-clone, typescript/no-unsafe-type-assertion -- forged, not cloned
  const forged = JSON.parse(
    JSON.stringify({ uri: FileSystem.cacheDirectory, isDirectory: true }),
  ) as Directory;

  return forged;
}

export const BACKING = `${FileSystem.cacheDirectory}harness-saf/`;

export const IS_ANDROID = Platform.OS === "android";

export function sourceUri(relativePath: string): string {
  if (IS_ANDROID) {
    return `content://${AUTHORITY}/tree/root/document/${encodeURIComponent(`root/${relativePath}`)}`;
  }

  return `${BACKING}${relativePath.split("/").map(encodeURIComponent).join("/")}`;
}

/** Picks in place with a persistable grant, so on Android the app then holds the tree's. */
export async function pickGranted(relativePath: string): Promise<File> {
  PickerTestHooks.scriptNextSelection([sourceUri(relativePath)], true);
  const file = await Picker.pickFile({ mode: "open" });

  if (file === undefined) {
    throw new Error("expected a picked file");
  }

  return file;
}

export async function names(directory: Directory): Promise<Array<string>> {
  if (!directory.exists) {
    return [];
  }

  return (await directory.list()).map((entry) => entry.basename).sort();
}

/** Only additions count: every import first sweeps empty folders earlier tests left. */
export async function newlyPublished(
  published: Directory,
  before: ReadonlyArray<string>,
): Promise<Array<string>> {
  return (await names(published)).filter((name) => !before.includes(name));
}

export async function expectNothingPublished(
  published: Directory,
  before: ReadonlyArray<string>,
): Promise<void> {
  expect(await newlyPublished(published, before)).toEqual([]);
}

export function pngBytes(): ArrayBuffer {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]).buffer;
}

export function directories() {
  return {
    backing: FileSystem.directory(BACKING),
    staging: FileSystem.directory(PickerTestHooks.importStagingDirectory),
    published: FileSystem.directory(PickerTestHooks.importPublishedDirectory),
  };
}

/** Registers the suite's backing hooks; call once inside a `describe`. */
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

export async function importOne(name: string): Promise<File> {
  PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
  const file = await Picker.pickFile();

  if (file === undefined) {
    throw new Error("expected an imported file");
  }

  return file;
}

export function expectCounters(requests: number, presentations: number): void {
  expect(PickerTestHooks.nativeRequestsStarted).toBe(requests);
  expect(PickerTestHooks.presentationsStarted).toBe(presentations);
}

export async function discard(copy: File): Promise<void> {
  const root = PickerTestHooks.importPublishedDirectory;
  expect(copy.uri.startsWith(root)).toBe(true);
  const request = copy.uri.slice(root.length).split("/")[0];
  await FileSystem.directory(`${root}${request}/`).remove({ idempotent: true });
}

/** On Android, a tree rooted at the sub-directory, as a chooser returns it. */
export function directoryUri(relativePath: string): string {
  if (IS_ANDROID) {
    return `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${relativePath}`)}`;
  }

  return `${BACKING}${relativePath.split("/").map(encodeURIComponent).join("/")}/`;
}
