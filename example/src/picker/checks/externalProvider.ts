import { Platform } from "react-native";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, EntryInfo, File } from "react-native-nitro-file-manager";

import {
  PREVIEW_COMMON_PNG,
  canonical as previewCanonical,
  hashOf,
  isPreviewFolder,
  outsideSandbox as previewOutsideSandbox,
  removeOwnedChild as previewRemoveOwnedChild,
} from "./previewProvider";

/**
 * The external boundary the external-provider drivers use, per platform. The iOS branch is
 * Preview's folder through Files and delegates to
 * `previewProvider.ts` unchanged. The Android branch is the emulator's system
 * `ExternalStorageProvider` (DocumentsUI's internal-storage root), where the flow's seed script
 * places `Download/nfm-ext-provider/common.png` with `adb push` before launch. Host seeding is
 * allowed there because that storage belongs to the OS provider, not to another app's sandbox.
 *
 * Both branches express child locations and URI comparisons through this object, because
 * `file://` children are `<dir>/<name>` while SAF children are `<tree>/document/<encoded id>`
 * and a single-document pick returns a plain `document/<id>` URI for the same document.
 */
export type ExternalProvider = {
  /** Fixture that belongs to the provider folder; read only, never written. */
  common: { name: string; size: number; type: string; sha256: string };
  storageKind: string;
  token: RegExp;
  /** A picked entry here came from outside this app's own storage. */
  isExternal(uri: string): boolean;
  canonical(uri: string): string;
  isProviderFolder(directory: Directory): Promise<boolean>;
  childUri(directory: Directory, name: string, isDirectory: boolean): string;
  childFile(directory: Directory, name: string): File;
  childDirectory(directory: Directory, name: string): Directory;
  /** Whether two URIs name the same document. */
  sameEntry(a: string, b: string): boolean;
  /** Whether `uri` names a document below `directory`. */
  isInside(directory: Directory, uri: string): boolean;
  /** Whether a `listInfo()` row is an immediate child of `directory` with a canonical URI. */
  isCanonicalChildRow(directory: Directory, row: EntryInfo): boolean;
  /** Whether a listing has a row for the child directory `name`. */
  listsChildDirectory(rows: Array<EntryInfo>, directory: Directory, name: string): boolean;
  removeOwnedChild(directory: Directory, name: string): Promise<boolean>;
};

const iosProvider: ExternalProvider = {
  common: PREVIEW_COMMON_PNG,
  storageKind: "external: another app's container (Preview), scoped",
  token: /^nfm-picker:2:ios:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  isExternal: previewOutsideSandbox,
  canonical: previewCanonical,
  isProviderFolder: isPreviewFolder,
  childUri: (directory, name, isDirectory) => `${directory.uri}${name}${isDirectory ? "/" : ""}`,
  childFile: (directory, name) => FileSystem.createFile(`${directory.uri}${name}`),
  childDirectory: (directory, name) => FileSystem.createDirectory(`${directory.uri}${name}/`),
  sameEntry: (a, b) => a === b,
  isInside: (directory, uri) => uri.startsWith(directory.uri),
  isCanonicalChildRow: (directory, row) => {
    const relative = row.uri.slice(directory.uri.length);
    const leaf = row.isDirectory ? relative.slice(0, -1) : relative;

    return (
      row.exists &&
      row.uri.startsWith(directory.uri) &&
      leaf.length > 0 &&
      !leaf.includes("/") &&
      row.isDirectory === row.uri.endsWith("/")
    );
  },
  listsChildDirectory: (rows, _directory, name) =>
    rows.some((row) => row.uri.includes(`/${name}/`)),
  removeOwnedChild: previewRemoveOwnedChild,
};

/** `ExternalStorageProvider`'s authority; its document ids are `primary:<path>`. */
const AUTHORITY = "content://com.android.externalstorage.documents/";

/** The seeded provider folder, relative to shared storage (`/sdcard`). */
export const ANDROID_PROVIDER_FOLDER = "Download/nfm-ext-provider";

type SafUri = { tree: string | undefined; document: string };

function parseSaf(uri: string): SafUri | undefined {
  if (!uri.startsWith(AUTHORITY)) {
    return undefined;
  }

  const path = uri.slice(AUTHORITY.length);
  const tree = /^tree\/([^/]+)(?:\/document\/([^/]+))?$/.exec(path);

  if (tree !== null) {
    const treeId = decodeURIComponent(tree[1] ?? "");

    return { tree: treeId, document: tree[2] === undefined ? treeId : decodeURIComponent(tree[2]) };
  }

  const document = /^document\/([^/]+)$/.exec(path);

  return document === null
    ? undefined
    : { tree: undefined, document: decodeURIComponent(document[1] ?? "") };
}

function documentId(uri: string): string | undefined {
  return parseSaf(uri)?.document;
}

function androidChildUri(directory: Directory, name: string): string {
  const parsed = parseSaf(directory.uri);

  if (parsed?.tree === undefined) {
    throw new Error(`Not a picked tree directory: ${directory.uri}`);
  }

  return `${AUTHORITY}tree/${encodeURIComponent(parsed.tree)}/document/${encodeURIComponent(`${parsed.document}/${name}`)}`;
}

const androidProvider: ExternalProvider = {
  // The shared 32x32 blue PNG (`OPEN_VIEWER_FIXTURES.png`), pushed by the flow's seed script:
  // printf '%s' <base64> | base64 -d | shasum -a 256
  common: {
    name: "common.png",
    size: 120,
    type: "image/png",
    sha256: "c8c1b59060f01e41800153c097a7d3984f4b031214cbc7ccdf8e9d3bd56cf637",
  },
  storageKind:
    "external: system ExternalStorageProvider (internal storage, Download), SAF tree grant",
  token: /^nfm-picker:2:android:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  isExternal: (uri) => documentId(uri)?.startsWith("primary:") === true,
  canonical: (uri) => uri,
  isProviderFolder: async (directory) => {
    if (documentId(directory.uri) !== `primary:${ANDROID_PROVIDER_FOLDER}`) {
      return false;
    }

    const file = androidProvider.childFile(directory, androidProvider.common.name);

    if (!file.exists || file.size !== androidProvider.common.size) {
      return false;
    }

    return (await hashOf(file)) === androidProvider.common.sha256;
  },
  childUri: (directory, name) => androidChildUri(directory, name),
  childFile: (directory, name) => FileSystem.createFile(androidChildUri(directory, name)),
  childDirectory: (directory, name) => FileSystem.createDirectory(androidChildUri(directory, name)),
  sameEntry: (a, b) => documentId(a) !== undefined && documentId(a) === documentId(b),
  isInside: (directory, uri) => {
    const parent = documentId(directory.uri);
    const child = documentId(uri);

    return parent !== undefined && child !== undefined && child.startsWith(`${parent}/`);
  },
  isCanonicalChildRow: (directory, row) => {
    const parent = parseSaf(directory.uri);
    const child = parseSaf(row.uri);

    if (parent?.tree === undefined || child === undefined) {
      return false;
    }

    const leaf = child.document.slice(parent.document.length + 1);

    return (
      row.exists &&
      child.tree === parent.tree &&
      child.document.startsWith(`${parent.document}/`) &&
      leaf.length > 0 &&
      !leaf.includes("/") &&
      row.uri === androidChildUri(directory, leaf)
    );
  },
  listsChildDirectory: (rows, directory, name) =>
    rows.some(
      (row) =>
        row.isDirectory && androidProvider.sameEntry(row.uri, androidChildUri(directory, name)),
    ),
  removeOwnedChild: async (directory, name) => {
    if (!name.startsWith("nfm-")) {
      throw new Error(`Refusing to remove non-owned child ${name}.`);
    }

    const child = FileSystem.createDirectory(androidChildUri(directory, name));

    if (!child.exists) {
      return false;
    }

    await child.remove();

    return true;
  },
};

export const externalProvider: ExternalProvider =
  Platform.OS === "android" ? androidProvider : iosProvider;

export { hashOf };
