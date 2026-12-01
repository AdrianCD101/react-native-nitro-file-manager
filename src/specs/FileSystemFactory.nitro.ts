import type { HybridObject } from "react-native-nitro-modules";

import type { EntryReference } from "../types/EntryReference";
import type { PublishRequest } from "../types/PublishRequest";
import type { Directory } from "./Directory.nitro";
import type { File } from "./File.nitro";
import type { FileSystemEntry } from "./FileSystemEntry.nitro";
import type { PublishOperation } from "./PublishOperation.nitro";
import type { RequestOperation } from "./RequestOperation.nitro";

/**
 * Creates {@linkcode File} and {@linkcode Directory} objects and exposes storage locations.
 * Directory properties are URI strings ending in `/`, not entry objects.
 * iOS accepts only local absolute `file://` URIs with an empty or `localhost`
 * authority, normalized to an empty authority. Raw paths, query strings, fragments,
 * invalid percent escapes, encoded slashes, and NUL characters (including encoded NUL)
 * are rejected. Android additionally supports `content://` and read-only `asset://`
 * URIs. Backend restrictions can cause individual operations to fail.
 */
export interface FileSystemFactory extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Internal request-scoped cancellation arbiter. */
  createRequestOperation(): RequestOperation;

  /** Internal publish-scoped cancellation arbiter. */
  createPublishOperation(): PublishOperation;

  /** Whether this device can publish: `true` on iOS and on Android API 29 and later. */
  readonly supportsPublish: boolean;

  /** Copy a readable file to Downloads on Android or the host's visible Documents on iOS. */
  publish(
    operation: PublishOperation,
    file: EntryReference,
    options?: PublishRequest,
  ): Promise<File>;

  /** App cache directory URI. The operating system may remove cached contents. */
  readonly cacheDirectory: string;

  /**
   * App-private directory that is never included in device or cloud backups, for large
   * files the app can download again. Android's no-backup files directory; on iOS a
   * `Library/NoBackup/` directory created on first access with the backup exclusion flag.
   */
  readonly noBackupDirectory: string;

  /** App document directory URI for persistent app-owned files. */
  readonly documentDirectory: string;

  /** Read-only app bundle URI; Android exposes bundled assets through `asset:///`. */
  readonly bundleDirectory: string;

  /**
   * App Library directory URI, or undefined on Android.
   * @platform ios
   */
  readonly libraryDirectory: string | undefined;

  /**
   * App-specific external cache URI, or undefined on iOS or when external storage is unavailable.
   * @platform android
   */
  readonly externalCacheDirectory: string | undefined;

  /**
   * App-specific persistent external-files URI, ending in `/`. Removed on
   * uninstall; undefined on iOS or when external storage is unavailable.
   * @platform android
   */
  readonly externalFilesDirectory: string | undefined;

  /**
   * Available app-specific external-files directory URIs, primary volume first.
   * Unavailable volumes are omitted; empty on iOS or when none are available.
   * @platform android
   */
  readonly externalFilesDirectories: Array<string>;

  /**
   * App group identifiers mapped to accessible shared container URIs.
   * On iOS, list identifiers in the host Info.plist's `NitroFileManagerAppGroups`
   * array and enable the matching App Groups entitlements. Unresolved groups are omitted.
   * Empty on Android or when no groups are configured.
   */
  readonly appleSharedContainers: Record<string, string>;

  /** Total capacity in bytes of the storage volume containing app data. Throws if unavailable. */
  getTotalDiskSpace(): number;

  /** Currently available capacity in bytes on the app data volume. Throws if unavailable; not a reservation or write guarantee. */
  getAvailableDiskSpace(): number;

  /**
   * Public Downloads directory URI, or undefined on iOS or when unavailable.
   * Does not grant write access; Use `publish` for a copy in Downloads or `Gallery.save` for photo-library media.
   * @platform android
   */
  readonly downloadDirectory: string | undefined;

  /**
   * Public camera media (DCIM) directory URI, or undefined on iOS or when unavailable.
   * Does not grant write access; Use `publish` for a copy in Downloads or `Gallery.save` for photo-library media.
   * @platform android
   */
  readonly dcimDirectory: string | undefined;

  /**
   * Public Pictures directory URI, or undefined on iOS or when unavailable.
   * Does not grant write access; Use `publish` for a copy in Downloads or `Gallery.save` for photo-library media.
   * @platform android
   */
  readonly picturesDirectory: string | undefined;

  /**
   * Public Movies directory URI, or undefined on iOS or when unavailable.
   * Does not grant write access; Use `publish` for a copy in Downloads or `Gallery.save` for photo-library media.
   * @platform android
   */
  readonly moviesDirectory: string | undefined;

  /**
   * Public Music directory URI, or undefined on iOS or when unavailable.
   * Does not grant write access; Use `publish` for a copy in Downloads or `Gallery.save` for photo-library media.
   * @platform android
   */
  readonly musicDirectory: string | undefined;

  /** Construct a file object without creating it on disk. Throws for invalid URIs or an existing directory at the URI. */
  createFile(uri: string): File;

  /** Construct a directory object without creating it on disk. Throws for invalid URIs or an existing file at the URI. */
  createDirectory(uri: string): Directory;

  /** Stat the URI synchronously and return the matching file or directory object. Throws if missing or its type cannot be resolved. */
  entry(uri: string): FileSystemEntry;

  /**
   * Resolve the URI synchronously, returning undefined only when no entry exists.
   * Invalid URIs, access failures, and unsupported entry kinds still throw.
   * @see {@linkcode FileSystemFactory.entry}
   */
  findEntry(uri: string): FileSystemEntry | undefined;
}
