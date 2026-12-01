import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

/**
 * The simulator's proven external boundary: the Preview app's
 * Documents folder, served to this app by Files (On My iPhone › Preview) with a
 * security-scoped URL outside this app's container. AG-7 iOS established it.
 *
 * Preview's own `common.png` is read only, never written. Every write a driver makes there goes
 * through the scoped access of a real Files pick and stays inside one owned subfolder whose
 * name starts with `nfm-`, which the driver creates and removes in the same run.
 */
export const PREVIEW_COMMON_PNG = {
  name: "common.png",
  size: 70,
  type: "image/png",
  // Recorded from the simulator's Preview container: shasum -a 256 Documents/common.png
  sha256: "497790947d4666760ce38f3c00e852c71fdb66cae849bae8e9ede352719e1581",
} as const;

/** The app's own container root; a picked entry outside it came from another app's storage. */
export function sandboxRoot(): string {
  return canonical(FileSystem.documentDirectory.replace(/Documents\/$/, ""));
}

/** `/private/var` and `/var` name the same place on iOS. */
export function canonical(uri: string): string {
  return uri.replace("file:///private/var/", "file:///var/");
}

export function outsideSandbox(uri: string): boolean {
  return uri.startsWith("file://") && !canonical(uri).startsWith(sandboxRoot());
}

export async function hashOf(file: File): Promise<string | undefined> {
  try {
    return await file.hash("sha256");
  } catch {
    return undefined;
  }
}

/** Whether this directory is Preview's folder: it lists Preview's own `common.png` unchanged. */
export async function isPreviewFolder(directory: Directory): Promise<boolean> {
  const rows = await directory.listInfo();
  const row = rows.find((entry) => entry.uri === `${directory.uri}${PREVIEW_COMMON_PNG.name}`);

  if (row === undefined || row.size !== PREVIEW_COMMON_PNG.size) {
    return false;
  }

  const file = FileSystem.createFile(row.uri);

  return (await hashOf(file)) === PREVIEW_COMMON_PNG.sha256;
}

/** Remove an owned `nfm-` child of the picked folder if a failed run left it. Returns whether it existed. */
export async function removeOwnedChild(directory: Directory, name: string): Promise<boolean> {
  if (!name.startsWith("nfm-")) {
    throw new Error(`Refusing to remove non-owned child ${name}.`);
  }

  const uri = `${directory.uri}${name}`;
  const asDirectory = FileSystem.createDirectory(`${uri}/`);

  if (asDirectory.exists) {
    await asDirectory.remove();

    return true;
  }

  // A File object for a directory path throws isADirectory, so only probe it as a file second.
  const asFile = FileSystem.createFile(uri);
  const existed = asFile.exists;

  if (existed) {
    await asFile.remove();
  }

  return existed;
}
