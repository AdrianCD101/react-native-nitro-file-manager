import { Directory } from "./Directory";
import { File } from "./File";
import { guard } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeEntryOf } from "./internal/nativeEntries";
import { readSlot } from "./internal/readSlot";
import { withAbortSignal } from "./internal/requestOperation";
import { requireNoNul } from "./internal/requireNoNul";
import type { Directory as DirectorySpec } from "./specs/Directory.nitro";
import type { File as FileSpec } from "./specs/File.nitro";
import type { FileSystemEntry as FileSystemEntrySpec } from "./specs/FileSystemEntry.nitro";
import type { FileSystemFactory as FileSystemFactorySpec } from "./specs/FileSystemFactory.nitro";
import type { PublishOptions } from "./types/PublishOptions";

/**
 * The filesystem root: storage locations, disk space, and the only way to
 * create {@linkcode File} and {@linkcode Directory} objects. The package exports
 * one instance as `FileSystem`.
 *
 * Directory properties are URI strings ending in `/`. Both platforms accept
 * absolute `file://` URIs with an empty or `localhost` authority; raw paths,
 * query strings, fragments, bad percent escapes, encoded slashes, and NUL are
 * rejected with `invalidPath`. Android also accepts read-only `asset://` URIs and
 * `content://` documents. Failures are `FileSystemError`s.
 */
export class FileSystemClient {
  /** @internal */
  static fromNative(native: FileSystemFactorySpec): FileSystemClient {
    return new FileSystemClient(native);
  }

  private constructor(native: FileSystemFactorySpec) {
    Object.defineProperty(this, NATIVE_FILE_SYSTEM, { value: native });
  }

  /**
   * Whether this device can {@linkcode FileSystemClient.publish}: `true` on iOS and on Android
   * API 29 and later, `false` below. Where it is `false`, a publish rejects `unsupported`.
   */
  get supportsPublish(): boolean {
    return nativeOf(this).supportsPublish;
  }

  /**
   * Copy a file to Downloads (Android API 29+) or the app's Documents in Files (iOS).
   * The source is preserved. Name clashes get ` (1)`, ` (2)`, etc. before the extension.
   * iOS requires `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`.
   * @param options Filename, destination subfolder, and cancellation signal.
   * @throws {FileSystemError} `unsupported` below Android API 29 (see
   * {@linkcode FileSystemClient.supportsPublish}); `permissionDenied` when an iOS host key is
   * missing; `isADirectory`, `notFound`, `invalidPath`, `cancelled`, or an I/O error on failure.
   */
  publish(file: File, options?: PublishOptions): Promise<File> {
    return withAbortSignal(
      options?.signal,
      () => nativeOf(this).createPublishOperation(),
      async (operation) => {
        const published = await nativeOf(this).publish(
          operation,
          entryReference(nativeEntryOf(file)),
          {
            name: options?.name,
            folder: options?.folder,
          },
        );

        return File.fromNative(published);
      },
      "Publish was cancelled",
    );
  }

  /** App cache directory URI. The operating system may remove cached contents. */
  get cacheDirectory(): string {
    return nativeOf(this).cacheDirectory;
  }

  /**
   * App-private directory excluded from device and cloud backups, for large files the app can
   * download again. Android's no-backup files directory; on iOS `Library/NoBackup/`, created and
   * flagged on first access.
   */
  get noBackupDirectory(): string {
    return nativeOf(this).noBackupDirectory;
  }

  /** App document directory URI for persistent app-owned files. */
  get documentDirectory(): string {
    return nativeOf(this).documentDirectory;
  }

  /** Read-only app bundle URI. On Android this is `asset:///`, the APK's assets. */
  get bundleDirectory(): string {
    return nativeOf(this).bundleDirectory;
  }

  /**
   * App Library directory URI, or `undefined` on Android.
   * @platform ios
   */
  get libraryDirectory(): string | undefined {
    return nativeOf(this).libraryDirectory;
  }

  /**
   * App-specific external cache URI, or `undefined` on iOS or when external storage is unavailable.
   * @platform android
   */
  get externalCacheDirectory(): string | undefined {
    return nativeOf(this).externalCacheDirectory;
  }

  /**
   * App-specific persistent external-files URI ending in `/`, usable without storage permission.
   * Contents are removed on uninstall. `undefined` on iOS or when external storage is unavailable.
   * @platform android
   * @see {@linkcode FileSystemClient.externalCacheDirectory}
   */
  get externalFilesDirectory(): string | undefined {
    return nativeOf(this).externalFilesDirectory;
  }

  /**
   * App-specific persistent external-files URIs ending in `/`, primary volume first, then
   * secondary volumes such as SD cards; unavailable volumes are omitted. Usable without storage
   * permission; contents are removed on uninstall. Empty on iOS or with no external volume.
   * @platform android
   * @see {@linkcode FileSystemClient.externalFilesDirectory}
   */
  get externalFilesDirectories(): Array<string> {
    return nativeOf(this).externalFilesDirectories;
  }

  /**
   * App group identifiers mapped to shared container URIs. On iOS, list the
   * identifiers in the host Info.plist `NitroFileManagerAppGroups` array and
   * enable the matching App Groups entitlements; unresolved groups are omitted.
   * Empty on Android or when no groups are configured.
   */
  get appleSharedContainers(): Record<string, string> {
    return nativeOf(this).appleSharedContainers;
  }

  /**
   * Public Downloads directory URI, or `undefined` on iOS or when unavailable.
   * Does not grant write access.
   * @platform android
   */
  get downloadDirectory(): string | undefined {
    return nativeOf(this).downloadDirectory;
  }

  /**
   * Public camera media (DCIM) directory URI, or `undefined` on iOS or when unavailable.
   * Does not grant write access.
   * @platform android
   */
  get dcimDirectory(): string | undefined {
    return nativeOf(this).dcimDirectory;
  }

  /**
   * Public Pictures directory URI, or `undefined` on iOS or when unavailable.
   * Does not grant write access.
   * @platform android
   */
  get picturesDirectory(): string | undefined {
    return nativeOf(this).picturesDirectory;
  }

  /**
   * Public Movies directory URI, or `undefined` on iOS or when unavailable.
   * Does not grant write access.
   * @platform android
   */
  get moviesDirectory(): string | undefined {
    return nativeOf(this).moviesDirectory;
  }

  /**
   * Public Music directory URI, or `undefined` on iOS or when unavailable.
   * Does not grant write access.
   * @platform android
   */
  get musicDirectory(): string | undefined {
    return nativeOf(this).musicDirectory;
  }

  /** Total capacity in bytes of the volume holding app data. */
  getTotalDiskSpace(): number {
    return guard(() => nativeOf(this).getTotalDiskSpace());
  }

  /** Available bytes on the app data volume now; not a reservation or a write guarantee. */
  getAvailableDiskSpace(): number {
    return guard(() => nativeOf(this).getAvailableDiskSpace());
  }

  /**
   * A {@linkcode File} object for a URI, which need not exist yet. Nothing touches the disk:
   * call {@linkcode File.create} or a write to create it.
   * @throws {FileSystemError} `invalidPath` or `unsupportedScheme` for a bad URI, `isADirectory`
   * when a directory is there.
   * @see {@linkcode Directory.createFile} to create a file inside a directory on disk.
   */
  file(uri: string): File {
    requireNoNul(uri, "A URI");

    return File.fromNative(guard(() => nativeOf(this).createFile(uri)));
  }

  /**
   * A {@linkcode Directory} object for a URI, which need not exist yet. Nothing touches the
   * disk: call {@linkcode Directory.create} to create it. File/asset URIs gain a trailing `/`;
   * SAF keeps its document URI.
   * @throws {FileSystemError} `invalidPath` or `unsupportedScheme` for a bad URI, `notADirectory`
   * when a file is there.
   * @see {@linkcode Directory.createDirectory} to create a directory inside a directory on disk.
   */
  directory(uri: string): Directory {
    requireNoNul(uri, "A URI");

    return Directory.fromNative(guard(() => nativeOf(this).createDirectory(uri)));
  }

  /**
   * Resolve an existing entry to a {@linkcode File} or {@linkcode Directory} by what is on disk.
   * @throws {FileSystemError} `notFound` when nothing exists at the URI.
   */
  entry(uri: string): File | Directory {
    requireNoNul(uri, "A URI");

    return wrapEntry(guard(() => nativeOf(this).entry(uri)));
  }

  /**
   * Resolve a URI synchronously to a {@linkcode File} or {@linkcode Directory}.
   * @returns The existing entry, or `undefined` when the entry or a parent is missing.
   * @throws {FileSystemError} Invalid URIs, denied access, and unsupported entry kinds still throw.
   * @see {@linkcode FileSystemClient.entry}
   */
  findEntry(uri: string): File | Directory | undefined {
    requireNoNul(uri, "A URI");
    const entry = guard(() => nativeOf(this).findEntry(uri));

    return entry === undefined ? undefined : wrapEntry(entry);
  }
}

function wrapEntry(entry: FileSystemEntrySpec): File | Directory {
  // The native factory returns a concrete file or directory; `isDirectory` says which.
  return entry.isDirectory
    ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isDirectory says the entry is a directory
      Directory.fromNative(entry as DirectorySpec)
    : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isDirectory says the entry is a file
      File.fromNative(entry as FileSpec);
}

// Not a private field, so a plain-object Jest mock still matches the public type.
const NATIVE_FILE_SYSTEM = Symbol("nativeFileSystem");

type Attached = { readonly [NATIVE_FILE_SYSTEM]?: FileSystemFactorySpec };

function nativeOf(fileSystem: FileSystemClient): FileSystemFactorySpec {
  // Only the constructor defines the symbol, always with a FileSystemFactorySpec; foreign objects
  // and copies read undefined.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the constructor defines the symbol
  const native = readSlot(fileSystem as Attached, NATIVE_FILE_SYSTEM);

  if (native === undefined) {
    throw new TypeError("Expected the FileSystem exported by react-native-nitro-file-manager");
  }

  return native;
}
