import { Directory } from "./Directory";
import { FileSystemError } from "./errors/FileSystemError";
import { File } from "./File";
import type { FileSystemEntry } from "./FileSystemEntry";
import { isEntryName } from "./internal/entryName";
import { guardAsync } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeEntryOf } from "./internal/nativeEntries";
import { nativeFileOf } from "./internal/nativeFiles";
import { withProgressGate } from "./internal/progressGate";
import { readSlot } from "./internal/readSlot";
import type { Directory as DirectorySpec } from "./specs/Directory.nitro";
import type { File as FileSpec } from "./specs/File.nitro";
import type { Picker as PickerSpec } from "./specs/Picker.nitro";
import type { PickerOperation } from "./specs/PickerOperation.nitro";
import type { ExportFileOptions } from "./types/ExportFileOptions";
import type { ExportFileRequest } from "./types/ExportFileRequest";
import type { MediaKind } from "./types/MediaKind";
import type { NitroFileManagerPickMediaRequest } from "./types/NitroFileManagerPickMediaRequest";
import type { PickDirectoryOptions } from "./types/PickDirectoryOptions";
import type { PickDirectoryRequest } from "./types/PickDirectoryRequest";
import type { PickerRegistration } from "./types/PickerRegistration";
import type { PickFileOptions } from "./types/PickFileOptions";
import type { PickFileRequest } from "./types/PickFileRequest";
import type { PickMediaFilesOptions } from "./types/PickMediaFilesOptions";
import type { PickMediaOptions } from "./types/PickMediaOptions";

/**
 * The system document picker, exposed as the `Picker` root. One chooser can be
 * open at a time. Dismissing a chooser is a normal outcome: single picks resolve
 * `undefined` and {@linkcode PickerClient.pickFiles} resolves `[]`. Failures are
 * `FileSystemError`s and options are validated before any UI appears.
 */
export class PickerClient {
  /** @internal */
  static fromNative(native: PickerSpec): PickerClient {
    return new PickerClient(native);
  }

  private constructor(native: PickerSpec) {
    Object.defineProperty(this, NATIVE_PICKER, { value: native });
  }

  /**
   * Let the user choose one file.
   * @param options See {@linkcode PickFileOptions}.
   * @throws {FileSystemError} Rejects `invalidArgument` for a malformed MIME type or a foreign
   * `initialDirectory`; `busy` while another chooser, share or open-with session holds the
   * presentation gate; `notForeground` while the app is not the foreground app (retry once
   * `AppState` is `active`; nothing is shown later). With the app in the foreground but no
   * window to present from (iOS), or no Activity (Android), it rejects `unknown`.
   */
  pickFile(options?: PickFileOptions): Promise<File | undefined> {
    return guardAsync(async () => {
      const request = toFileRequest(options);
      const native = nativeOf(this);
      const onImportStart = importStartOf(options);

      const picked = await runPick(native, options?.signal, (operation) =>
        withProgressGate(onImportStart, (notify) => native.pickFile(operation, request, notify)),
      );

      return picked === undefined ? undefined : File.fromNative(picked);
    });
  }

  /**
   * Let the user choose any number of files.
   * @param options See {@linkcode PickFileOptions}.
   * @throws {FileSystemError} As {@linkcode PickerClient.pickFile}.
   */
  pickFiles(options?: PickFileOptions): Promise<Array<File>> {
    return guardAsync(async () => {
      const request = toFileRequest(options);
      const native = nativeOf(this);
      const onImportStart = importStartOf(options);

      const picked = await runPick(native, options?.signal, (operation) =>
        withProgressGate(onImportStart, (notify) => native.pickFiles(operation, request, notify)),
      );

      return picked.map((file) => File.fromNative(file));
    });
  }

  /**
   * Let the user choose one photo or video through the system photo picker, and import a copy the
   * caller owns. No permission is needed. The file keeps its original format, such as HEIC or
   * HEVC; a Live Photo arrives as its still image. iOS keeps a photo's location unless the person
   * turns it off; Android removes it, but {@linkcode PickMediaOptions.android} can request it.
   * @param options See {@linkcode PickMediaOptions}.
   * @throws {FileSystemError} Rejects `invalidArgument` for a kind other than `'image'` or
   * `'video'`, or an `android.requestLocation` that is not a boolean; `busy` and `notForeground` as {@linkcode PickerClient.pickFile}; `ioError` when
   * the item cannot be loaded, such as an iCloud photo while offline; `cancelled` on abort.
   */
  pickMediaFile(options?: PickMediaOptions): Promise<File | undefined> {
    return guardAsync(async () => {
      const request = toMediaRequest(options);
      const onImportStart = importStartListener(options);
      const native = nativeOf(this);

      const picked = await runPick(native, options?.signal, (operation) =>
        native.pickMediaFile(operation, request, onImportStart),
      );

      return picked === undefined ? undefined : File.fromNative(picked);
    });
  }

  /**
   * Let the user choose photos and videos through the system photo picker, and import copies the
   * caller owns, all or none: one item that cannot be loaded fails the whole pick. The order is
   * unspecified. Dismissal resolves `[]`.
   * @param options See {@linkcode PickMediaFilesOptions}.
   * @throws {FileSystemError} As {@linkcode PickerClient.pickMediaFile}, and `invalidArgument`
   * for a `limit` that is not a whole number of 1 or more.
   */
  pickMediaFiles(options?: PickMediaFilesOptions): Promise<Array<File>> {
    return guardAsync(async () => {
      const request = toMediaFilesRequest(options);
      const onImportStart = importStartListener(options);
      const native = nativeOf(this);

      const picked = await runPick(native, options?.signal, (operation) =>
        native.pickMediaFiles(operation, request, onImportStart),
      );

      return picked.map((file) => File.fromNative(file));
    });
  }

  /**
   * Let the user grant a directory. It is opened in place: on iOS under security
   * scope, on Android as a Storage Access Framework tree. Use `Picker.persist`
   * to establish and save access across launches on either platform.
   * @param options See {@linkcode PickDirectoryOptions}.
   * @throws {FileSystemError} Rejects `invalidArgument` for a foreign `initialDirectory`;
   * `busy` and `notForeground` as {@linkcode PickerClient.pickFile}.
   */
  pickDirectory(options?: PickDirectoryOptions): Promise<Directory | undefined> {
    return guardAsync(async () => {
      const request = toDirectoryRequest(options);
      const native = nativeOf(this);

      const picked = await runPick(native, options?.signal, (operation) =>
        native.pickDirectory(operation, request),
      );

      return picked === undefined ? undefined : Directory.fromNative(picked);
    });
  }

  /**
   * Let the user choose where a copy of `file` is written, through the system "save to" chooser;
   * the source stays where it is. The result is the destination opened in place, so later writes
   * reach it and `Picker.persist` can keep access across launches. Dismissal resolves `undefined`.
   * @param options See {@linkcode ExportFileOptions}.
   * @throws {FileSystemError} Rejects `invalidArgument` for a foreign or directory entry, an
   * unusable `suggestedName` or a foreign `initialDirectory`; `busy` and `notForeground` as
   * {@linkcode PickerClient.pickFile}; `notFound` when the source does not exist; `cancelled`
   * on abort.
   */
  exportFile(file: File, options?: ExportFileOptions): Promise<File | undefined> {
    return guardAsync(async () => {
      const source = entryReference(nativeFileOf(file));
      const request = toExportRequest(options);
      const native = nativeOf(this);

      const exported = await runPick(native, options?.signal, (operation) =>
        native.exportFile(operation, source, request),
      );

      return exported === undefined ? undefined : File.fromNative(exported);
    });
  }

  /**
   * Establish durable access and save an independent registration for `entry`.
   * Store the opaque token for {@linkcode PickerClient.restore}; release that
   * registration with {@linkcode PickerClient.forget}. Success verifies current
   * access, not immunity from later deletion or permission revocation. Registering
   * a cache file does not preserve its contents against OS cache eviction.
   * @throws {FileSystemError} `invalidArgument` for a foreign entry, `notFound` for
   * a missing source, or `permissionDenied` when durable access cannot be established.
   */
  persist(entry: FileSystemEntry): Promise<string> {
    return guardAsync(() => nativeOf(this).persist(entryReference(nativeEntryOf(entry))));
  }

  /**
   * List every committed registration, one per `persist` call and in no set order, including
   * tokens lost before the app saved them. Reads stored metadata only: access is not verified,
   * unavailable sources stay listed to retry or forget, and basenames are `persist` snapshots.
   * @throws {FileSystemError} A storage error if the registry cannot be read.
   */
  listRegistrations(): Promise<Array<PickerRegistration>> {
    return guardAsync(() => nativeOf(this).listRegistrations());
  }

  /**
   * Restore a registration as a usable {@linkcode File} or {@linkcode Directory}.
   * Narrow with `isDirectory`. Failure leaves the registration saved for retry.
   * @throws {FileSystemError} `notFound` for a forgotten/missing registration or source,
   * `invalidArgument` for malformed/incompatible tokens, or `permissionDenied` for revoked access.
   */
  restore(token: string): Promise<File | Directory> {
    return guardAsync(async () => {
      const entry = await nativeOf(this).restore(token);

      // Native returns a concrete directory or file object typed as the base entry.
      return entry.isDirectory
        ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isDirectory says the entry is a directory
          Directory.fromNative(entry as DirectorySpec)
        : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isDirectory says the entry is a file
          File.fromNative(entry as FileSpec);
    });
  }

  /**
   * Durably invalidate one saved registration; repeat calls with a valid token succeed. Other
   * registrations, and entries and handles still alive, keep access until they end. The source is
   * not deleted.
   * @throws {FileSystemError} `invalidArgument` for malformed/incompatible tokens,
   * or a storage error if the registration cannot be durably forgotten.
   */
  forget(token: string): Promise<void> {
    return guardAsync(() => nativeOf(this).forget(token));
  }
}

/** Native chooses cancellation versus committed success; never race its Promise in JS. */
async function runPick<T>(
  native: PickerSpec,
  signal: AbortSignal | undefined,
  start: (operation: PickerOperation) => Promise<T>,
): Promise<T> {
  if (signal?.aborted) {
    throw new FileSystemError("cancelled", "The picker was cancelled");
  }

  const operation = native.createOperation();
  const cancel = () => operation.cancel();
  signal?.addEventListener("abort", cancel);

  try {
    if (signal?.aborted) {
      cancel();
    }

    return await start(operation);
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

function importStartOf(
  options: PickFileOptions | undefined,
): ((count: number) => void) | undefined {
  return options?.mode === "open" ? undefined : options?.onImportStart;
}

function toFileRequest(options: PickFileOptions | undefined): PickFileRequest | undefined {
  if (options === undefined) {
    return undefined;
  }

  return {
    types: options.types,
    mode: options.mode,
    initialDirectory:
      options.initialDirectory === undefined
        ? undefined
        : entryReference(nativeEntryOf(options.initialDirectory)),
  };
}

const MEDIA_KINDS: ReadonlyArray<MediaKind> = ["image", "video"];

/** An empty `kinds` means both kinds, as an empty `types` means no filter for `pickFiles`. */
function toMediaRequest(
  options: PickMediaOptions | undefined,
): NitroFileManagerPickMediaRequest | undefined {
  if (options === undefined) {
    return undefined;
  }

  const kinds = options.kinds;

  if (kinds !== undefined && (!Array.isArray(kinds) || !kinds.every(isMediaKind))) {
    throw new FileSystemError("invalidArgument", "kinds may only contain 'image' and 'video'");
  }

  const androidRequestLocation = options.android?.requestLocation;

  if (androidRequestLocation !== undefined && typeof androidRequestLocation !== "boolean") {
    throw new FileSystemError("invalidArgument", "android.requestLocation must be a boolean");
  }

  return {
    kinds: kinds === undefined || kinds.length === 0 ? undefined : kinds,
    androidRequestLocation,
  };
}

function toMediaFilesRequest(
  options: PickMediaFilesOptions | undefined,
): NitroFileManagerPickMediaRequest | undefined {
  const request = toMediaRequest(options);

  if (request === undefined || options === undefined) {
    return request;
  }

  const limit = options.limit;

  if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1)) {
    throw new FileSystemError("invalidArgument", "limit must be a whole number of 1 or more");
  }

  return { ...request, limit };
}

function isMediaKind(kind: unknown): kind is MediaKind {
  return MEDIA_KINDS.some((known) => known === kind);
}

/** Native always gets a listener, so it never has to tell a missing one from a present one. */
function importStartListener(options: PickMediaOptions | undefined): (count: number) => void {
  const listener = options?.onImportStart;

  if (listener === undefined) {
    return ignoreImportStart;
  }

  return (count) => listener(count);
}

function ignoreImportStart(): void {}

function toDirectoryRequest(
  options: PickDirectoryOptions | undefined,
): PickDirectoryRequest | undefined {
  if (options === undefined) {
    return undefined;
  }

  return {
    initialDirectory:
      options.initialDirectory === undefined
        ? undefined
        : entryReference(nativeEntryOf(options.initialDirectory)),
  };
}

function toExportRequest(options: ExportFileOptions | undefined): ExportFileRequest | undefined {
  if (options === undefined) {
    return undefined;
  }

  if (options.suggestedName !== undefined) {
    requireEntryName(options.suggestedName);
  }

  return {
    suggestedName: options.suggestedName,
    initialDirectory:
      options.initialDirectory === undefined
        ? undefined
        : entryReference(nativeEntryOf(options.initialDirectory)),
  };
}

/** Native validates too; this keeps an unusable name from ever reaching the chooser. */
function requireEntryName(name: string): void {
  if (!isEntryName(name)) {
    throw new FileSystemError(
      "invalidArgument",
      "suggestedName must be a single filename without separators or control characters",
    );
  }
}

// Not a private field, so a plain-object Jest mock still matches the public type.
const NATIVE_PICKER = Symbol("nativePicker");

type Attached = { readonly [NATIVE_PICKER]?: PickerSpec };

function nativeOf(picker: PickerClient): PickerSpec {
  // Only the constructor defines the symbol, always with a PickerSpec; foreign objects and copies
  // read undefined.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the constructor defines the symbol
  const native = readSlot(picker as Attached, NATIVE_PICKER);

  if (native === undefined) {
    throw new TypeError("Expected the Picker exported by react-native-nitro-file-manager");
  }

  return native;
}
