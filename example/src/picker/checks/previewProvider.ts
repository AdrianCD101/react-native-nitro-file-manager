import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Preview's Documents folder, served by Files with a security-scoped URL outside this app's
// container. Drivers write only inside an `nfm-` subfolder they create and remove in one run.
export const PREVIEW_COMMON_PNG = {
  name: "common.png",
  size: 70,
  type: "image/png",
  // Recorded from the simulator's Preview container: shasum -a 256 Documents/common.png
  sha256: "497790947d4666760ce38f3c00e852c71fdb66cae849bae8e9ede352719e1581",
} as const;

// A picked entry outside this came from another app's storage.
export function sandboxRoot(): string {
  return canonical(FileSystem.documentDirectory.replace(/Documents\/$/, ""));
}

// `/private/var` and `/var` name the same place on iOS.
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

export async function isPreviewFolder(directory: Directory): Promise<boolean> {
  const rows = await directory.listInfo();
  const row = rows.find((entry) => entry.uri === `${directory.uri}${PREVIEW_COMMON_PNG.name}`);

  if (row === undefined || row.size !== PREVIEW_COMMON_PNG.size) {
    return false;
  }

  const file = FileSystem.file(row.uri);

  return (await hashOf(file)) === PREVIEW_COMMON_PNG.sha256;
}

export async function removeOwnedChild(directory: Directory, name: string): Promise<boolean> {
  if (!name.startsWith("nfm-")) {
    throw new Error(`Refusing to remove non-owned child ${name}.`);
  }

  const uri = `${directory.uri}${name}`;
  const asDirectory = FileSystem.directory(`${uri}/`);

  if (asDirectory.exists) {
    await asDirectory.remove();

    return true;
  }

  // A File object for a directory path throws isADirectory, so only probe it as a file second.
  const asFile = FileSystem.file(uri);
  const existed = asFile.exists;

  if (existed) {
    await asFile.remove();
  }

  return existed;
}
