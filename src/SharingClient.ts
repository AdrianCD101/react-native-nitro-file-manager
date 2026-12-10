import { FileSystemError } from "./errors/FileSystemError";
import type { File } from "./File";
import { guardAsync } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeFileOf } from "./internal/nativeFiles";
import { readSlot } from "./internal/readSlot";
import type { Sharing as SharingSpec } from "./specs/Sharing.nitro";
import type { EntryReference } from "./types/EntryReference";
import type { ShareOptions } from "./types/ShareOptions";
import type { ShareProgress } from "./types/ShareProgress";
import type { ShareResult } from "./types/ShareResult";

/**
 * Outbound system handoffs, exposed as the `Sharing` root. Share prepared copies
 * with {@linkcode SharingClient.share}, or open originals with {@linkcode SharingClient.openWith}.
 * @see {@linkcode SharingClient.share}
 */
export class SharingClient {
  /** @internal */
  static fromNative(native: SharingSpec): SharingClient {
    return new SharingClient(native);
  }

  private constructor(native: SharingSpec) {
    Object.defineProperty(this, NATIVE_SHARING, { value: native });
  }

  /**
   * Show apps that can open an existing file, with no library-managed copy. Keep the original and
   * any provider access available, and do not move, remove or overwrite it, while the recipient
   * needs it, including after fulfillment. Edits are not promised to reach the original.
   * Resolves on reported handoff or normal dismissal, never on completed reads. Needs a
   * foreground presenter and shares the picker/share presentation gate. Unlike
   * {@linkcode SharingClient.share}, Android assets must first be copied to a local file, and an
   * Android local file must be in the app's files, cache, external files or external cache
   * directory. There is no cancellation option.
   * @param file One File created by this library.
   * @returns The outcome and recipient identifier when reported.
   * @throws {FileSystemError} `noHandler` if no app can open the file, `notFound`
   * for a missing source, `unsupportedScheme` for Android assets, or
   * `invalidArgument` for foreign/directory inputs or an Android local file outside
   * those directories (such as `noBackupDirectory`); `busy` while another chooser, share or
   * open-with session is showing (retry once it ends); `notForeground` when the app is not the
   * foreground app (wait for `AppState` `active`, then retry).
   * Other access and presentation failures retain their filesystem error codes.
   */
  openWith(file: File): Promise<ShareResult> {
    return guardAsync(() => nativeOf(this).open(entryReference(nativeFileOf(file))));
  }

  /**
   * Prepare every attachment and open the system share sheet, keeping input order, duplicates,
   * usable filenames and known MIME types. Keep originals stable during preparation; removing one
   * after fulfillment does not remove its shared copy. Copies are cache files, swept on later
   * shares after 24 hours and evictable earlier by the OS; no recipient window is guaranteed.
   * Resolves on reported handoff or normal dismissal, never on delivery or completed reads. The
   * app must be the foreground app, or the share rejects `notForeground`; while another chooser,
   * share or open-with session is showing it rejects `busy`. Wait for
   * `AppState` to report `active` before sharing.
   * @param files One file or a nonempty batch; no artificial count/byte cap.
   * @param options See {@linkcode ShareOptions}; recipients may ignore text with files attached.
   * @returns `handed-off` or `dismissed`, plus the platform activity when known.
   * @throws {FileSystemError} `invalidArgument` for an empty batch, a foreign or directory input,
   * or an invalid `ios.excludedActivityTypes` entry, on both platforms and before any copy is
   * prepared. Existing filesystem codes for preparation/presentation failures. Accepted
   * pre-presentation abort rejects `cancelled` promptly.
   */
  share(files: File | Array<File>, options?: ShareOptions): Promise<ShareResult> {
    return guardAsync(async () => {
      const sources = nativeSourcesOf(files);
      const iosExcludedActivityTypes = excludedActivityTypesOf(options);
      const signal = options?.signal;

      if (signal?.aborted) {
        throw new FileSystemError("cancelled", "Sharing preparation was cancelled");
      }

      const native = nativeOf(this);
      const operation = native.createOperation();
      const cancel = () => operation.cancel();
      const progress = progressGate(options?.onProgress);
      signal?.addEventListener("abort", cancel);

      try {
        return await native.share(
          operation,
          {
            files: sources,
            text: options?.text,
            subject: options?.subject,
            iosExcludedActivityTypes,
          },
          progress.notify,
        );
      } finally {
        progress.stop();
        signal?.removeEventListener("abort", cancel);
      }
    });
  }
}

function nativeSourcesOf(files: File | Array<File>): Array<EntryReference> {
  const inputs = Array.isArray(files) ? files : [files];

  if (inputs.length === 0) {
    throw new FileSystemError("invalidArgument", "Share at least one file");
  }

  // Array.from visits holes too; a sparse batch must never reach native code.
  return Array.from(inputs, (file) => entryReference(nativeFileOf(file)));
}

/** Validated on both platforms (ADR-0029); an empty list reaches native as absent. */
function excludedActivityTypesOf(options: ShareOptions | undefined): Array<string> | undefined {
  const types = options?.ios?.excludedActivityTypes;

  if (types === undefined) {
    return undefined;
  }

  if (!Array.isArray(types)) {
    throw new FileSystemError("invalidArgument", "ios.excludedActivityTypes must be an array");
  }

  // Array.from turns holes into undefined, so a sparse list fails like one with an undefined entry.
  const copy = Array.from(types);

  if (!copy.every(isActivityType)) {
    throw new FileSystemError(
      "invalidArgument",
      "Each ios.excludedActivityTypes entry must be a nonblank activity type without NUL",
    );
  }

  return copy.length === 0 ? undefined : copy;
}

/** A nonblank string without NUL, which `UIActivity.ActivityType` can match. */
function isActivityType(type: unknown): type is string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Sharing.share parses untyped caller input here, its one boundary
  return typeof type === "string" && type.trim().length > 0 && !type.includes("\0");
}

function nativeOf(client: SharingClient): SharingSpec {
  // SAFETY: only the constructor defines the symbol, always with a SharingSpec; foreign objects and
  // copies read undefined.
  const native = readSlot(client as Attached, NATIVE_SHARING);

  if (native === undefined) {
    throw new TypeError("Expected the Sharing exported by react-native-nitro-file-manager");
  }

  return native;
}

/** Forwards progress until `stop()`; native may still report after settlement. */
function progressGate(onProgress: ShareOptions["onProgress"]) {
  let listening = true;

  const notify =
    onProgress === undefined
      ? undefined
      : (progress: ShareProgress) => {
          if (listening) {
            onProgress(progress);
          }
        };

  const stop = () => {
    listening = false;
  };

  return { notify, stop };
}

const NATIVE_SHARING = Symbol("nativeSharing");

type Attached = { readonly [NATIVE_SHARING]?: SharingSpec };
