import type { Directory } from "./Directory";
import { File } from "./File";
import { guardAsync } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeEntryOf } from "./internal/nativeEntries";
import { nativeFileOf } from "./internal/nativeFiles";
import { notificationFieldsOf } from "./internal/notificationFields";
import { withProgressGate } from "./internal/progressGate";
import { readSlot } from "./internal/readSlot";
import { withAbortSignal, withAbortSignalDecidedNatively } from "./internal/requestOperation";
import { transferError } from "./internal/transferError";
import type { Network as NetworkSpec } from "./specs/Network.nitro";
import type { TransferOperation } from "./specs/TransferOperation.nitro";
import type { AttachBackgroundDownloadOptions } from "./types/AttachBackgroundDownloadOptions";
import type { AttachBackgroundUploadOptions } from "./types/AttachBackgroundUploadOptions";
import type { BackgroundDownloadOptions } from "./types/BackgroundDownloadOptions";
import type { BackgroundDownloadRecord } from "./types/BackgroundDownloadRecord";
import type { BackgroundUploadOptions } from "./types/BackgroundUploadOptions";
import type { BackgroundUploadRecord } from "./types/BackgroundUploadRecord";
import type { BackgroundUploadResult } from "./types/BackgroundUploadResult";
import type { ByteProgress } from "./types/ByteProgress";
import type { DownloadOptions } from "./types/DownloadOptions";
import type { MultipartRequest } from "./types/MultipartRequest";
import type { ResumeDownloadOptions } from "./types/ResumeDownloadOptions";
import type { UploadBody } from "./types/UploadBody";
import type { UploadOptions } from "./types/UploadOptions";
import type { UploadResult } from "./types/UploadResult";

/**
 * HTTP transfers between one local file and one URL, exposed as the `Network` root. Retries,
 * auth refresh and upload protocols stay with the app, which passes `headers` per request.
 * A download follows a redirect to another origin without the caller's `headers`, and an upload
 * stops there, so `headers` and a body never reach a server the app did not name; iOS background
 * transfers are the exception, as the system follows their redirects. Certificates are validated
 * and platform idle timeouts apply, with no option.
 * A started transfer runs until it settles even when its promise is dropped; a background one
 * also outlives the app's process.
 * Failures are `FileSystemError`s.
 */
export class NetworkClient {
  /** @internal */
  static fromNative(native: NetworkSpec): NetworkClient {
    return new NetworkClient(native);
  }

  private constructor(native: NetworkSpec) {
    Object.defineProperty(this, NATIVE_NETWORK, { value: native });
  }

  /**
   * GET `url` into `to` and resolve with the downloaded file. A reply outside 2xx writes
   * nothing. The body is swapped in only when complete, so a stopped or failed download leaves
   * an existing file untouched. A redirect to another origin is followed without
   * `options.headers`; one from `https` to `http` is not followed.
   * @param url An absolute `http` or `https` URL.
   * @param to A `File` is the exact destination. A `Directory` gets a file named from the reply's
   * `Content-Disposition`, then the final URL's last path segment, then `download`. Any
   * destination `copy` can write to, Android picked folders included.
   * @param options See {@linkcode DownloadOptions}.
   * @throws {FileSystemError} `httpError` with `status` for a reply outside 2xx, a redirect from
   * `https` to `http` included; `networkError` when the server cannot be reached or the connection
   * fails; `cancelled` after an abort; `alreadyExists` without `overwrite`; `isADirectory` for
   * a folder in the way; `notFound` for a missing parent folder; `invalidArgument` for a bad URL
   * or a destination this library did not create. A `resumable` download that kept its partial
   * file sets `resumeData`.
   */
  download(url: string, to: File | Directory, options?: DownloadOptions): Promise<File> {
    return transfer(
      options?.signal,
      options?.onProgress,
      () => nativeOf(this).createOperation(),
      (operation, notify) =>
        withProgressGate(options?.onResumeData, async (notifyResumeData) =>
          File.fromNative(
            await nativeOf(this).download(
              operation,
              url,
              entryReference(nativeEntryOf(to)),
              {
                headers: options?.headers,
                overwrite: options?.overwrite,
                resumable: options?.resumable,
              },
              notify,
              notifyResumeData,
            ),
          ),
        ),
    );
  }

  /**
   * Continue a download that kept its partial file. The request sends `Range` and `If-Range`, so
   * a file that changed on the server starts over rather than being spliced. It starts over,
   * sending neither, when the first reply had neither a strong `ETag` (RFC 9110) nor
   * `Last-Modified`, or the partial file is gone; also when the server sends the whole file. A
   * failure keeps the partial file and sets `resumeData` again.
   *
   * A download that still writes the partial file, such as one a JS reload left running, is taken
   * over: it stops, its promise rejects `cancelled`, and this one continues from its bytes. When it
   * finishes first, this one starts over, so it rejects `alreadyExists` without `overwrite`.
   * @param resumeData The `FileSystemError.resumeData` of the stopped download, or the string
   * {@linkcode DownloadOptions.onResumeData} gave while it ran.
   * @param options See {@linkcode ResumeDownloadOptions}.
   * @throws {FileSystemError} As {@linkcode NetworkClient.download}; `invalidArgument` for resume
   * data that is malformed or came from the other platform.
   */
  resumeDownload(resumeData: string, options?: ResumeDownloadOptions): Promise<File> {
    return transfer(
      options?.signal,
      options?.onProgress,
      () => nativeOf(this).createOperation(),
      (operation, notify) =>
        withProgressGate(options?.onResumeData, async (notifyResumeData) =>
          File.fromNative(
            await nativeOf(this).resumeDownload(
              operation,
              resumeData,
              { url: options?.url, headers: options?.headers },
              notify,
              notifyResumeData,
            ),
          ),
        ),
    );
  }

  /**
   * Delete the partial file `resumeData` names; nothing else removes it. A repeat call, or one
   * after the resumed download completed, does nothing. Call it only once the download has stopped.
   * @throws {FileSystemError} `invalidArgument` for resume data that is malformed or came from
   * the other platform.
   */
  discardResumeData(resumeData: string): Promise<void> {
    return guardAsync(() => nativeOf(this).discardResumeData(resumeData));
  }

  /**
   * Send `file` to `url` and resolve with the server's reply for any status. A redirect to
   * another origin is not followed: its 3xx reply is the result.
   * @param file Any `File` this library can read: `file://`, and on Android `content://` and
   * `asset://`.
   * @param url An absolute `http` or `https` URL.
   * @param options See {@linkcode UploadOptions}.
   * @throws {FileSystemError} `notFound` for a missing file; `networkError` when the server
   * cannot be reached, the connection fails or the reply's body is larger than 16 MiB;
   * `cancelled` after an abort; `invalidArgument` for a bad URL, a `Directory`, or a file this
   * library did not create.
   */
  upload(file: File, url: string, options?: UploadOptions): Promise<UploadResult> {
    const body = options?.body;

    return transfer(
      options?.signal,
      options?.onProgress,
      () => nativeOf(this).createOperation(),
      (operation, notify) =>
        nativeOf(this).upload(
          operation,
          entryReference(nativeFileOf(file)),
          url,
          {
            method: options?.method,
            headers: options?.headers,
            mimeType: options?.mimeType,
            multipart: multipartOf(body),
          },
          notify,
        ),
    );
  }

  /**
   * Whether this device can run background downloads: `true` on iOS and on Android 14 (API 34)
   * and later, `false` below. Where it is `false`, use {@linkcode NetworkClient.download},
   * which runs only while the app does.
   */
  get supportsBackgroundDownloads(): boolean {
    return nativeOf(this).supportsBackgroundDownloads;
  }

  /**
   * GET `url` into `to` as a download the system carries on after the app is suspended or
   * killed, and resolve with the downloaded file. A record under `options.id`, stored before the
   * transfer begins, holds the outcome until this promise or
   * {@linkcode NetworkClient.attachBackgroundDownload} delivers it, which frees the id. After a
   * JS reload or a relaunch, attach by id.
   *
   * Start it from the foreground app. A stop from outside (the system, low memory, a reboot, the
   * app switcher) is not an error: the download stays `active` and continues, on Android after a
   * dropped job only as {@linkcode NetworkClient.pendingBackgroundDownloads} describes. A reply
   * outside 2xx, a destination problem, or a connection that fails without progress ends it
   * `failed`.
   * @param url An absolute `http` or `https` URL.
   * @param to As {@linkcode NetworkClient.download} takes it, but inside the app's own storage;
   * move the file to a picked folder after it arrives.
   * @param options See {@linkcode BackgroundDownloadOptions}.
   * @throws {FileSystemError} Before anything starts, leaving no record: `unsupported` where
   * {@linkcode NetworkClient.supportsBackgroundDownloads} is `false`; `alreadyExists` when the id
   * still has a record, or the destination file exists without `overwrite`; `notForeground` when
   * the app is not the foreground app; `permissionDenied` on Android when the system does not let
   * the app run user-initiated jobs; `invalidArgument` for a destination outside the app's
   * storage, an empty id, a bad URL, or an `android.notification` value that is blank, holds NUL
   * or is not a string (on both platforms); `cancelled` for an aborted signal. Later, as
   * {@linkcode NetworkClient.download}: `httpError` with `status`, `networkError`, `cancelled`,
   * `alreadyExists`, `isADirectory`, `notFound`.
   */
  backgroundDownload(
    url: string,
    to: File | Directory,
    options: BackgroundDownloadOptions,
  ): Promise<File> {
    // Read inside the guard, so a call without options rejects like every other failure.
    return guardAsync(() => {
      const { id, headers, overwrite, allowMetered, signal, onProgress, android } = options;
      const notification = notificationFieldsOf(android);

      return transfer(
        signal,
        onProgress,
        () => nativeOf(this).createOperation(),
        async (operation, notify) =>
          File.fromNative(
            await nativeOf(this).backgroundDownload(
              operation,
              url,
              entryReference(nativeEntryOf(to)),
              { id, headers, overwrite, allowMetered, ...notification },
              notify,
            ),
          ),
      );
    });
  }

  /**
   * List the background downloads still running or whose outcome has not reached the app; call
   * it at launch to find downloads to attach to. Resolves `[]` on a device without background
   * downloads. On Android, a download whose job the system dropped continues only once the
   * foreground app loads this library again, calls this, or attaches to it; each such call asks
   * the system for a new job, and a refused job is asked for again on the next.
   */
  pendingBackgroundDownloads(): Promise<Array<BackgroundDownloadRecord>> {
    return guardAsync(() => nativeOf(this).pendingBackgroundDownloads());
  }

  /**
   * Join the background download `id` and settle with its outcome: at once for a finished
   * download, otherwise with progress until it ends. Several promises may wait on one id and all
   * settle alike; once the outcome is delivered the record is gone.
   * @param id The id given to {@linkcode NetworkClient.backgroundDownload}.
   * @param options See {@linkcode AttachBackgroundDownloadOptions}.
   * @throws {FileSystemError} `notFound` for an id with no record, also on a device without
   * background downloads; otherwise the download's own failure, as
   * {@linkcode NetworkClient.backgroundDownload}. `cancelled` after an abort, or after the
   * user pressed Cancel on the Android notification.
   */
  attachBackgroundDownload(id: string, options?: AttachBackgroundDownloadOptions): Promise<File> {
    return withAbortSignalDecidedNatively(
      options?.signal,
      () => nativeOf(this).createOperation(),
      (operation) =>
        settleTransfer(operation, options?.onProgress, async (notify) =>
          File.fromNative(await nativeOf(this).attachBackgroundDownload(operation, id, notify)),
        ),
    );
  }

  /**
   * Whether this device can run background uploads: `true` on iOS and on Android 14 (API 34)
   * and later, `false` below. Where it is `false`, use {@linkcode NetworkClient.upload}, which
   * runs only while the app does.
   */
  get supportsBackgroundUploads(): boolean {
    return nativeOf(this).supportsBackgroundUploads;
  }

  /**
   * Send `file` to `url` as an upload the system carries on after the app is suspended or
   * killed, and resolve with the reply's status and headers, for any status; the reply's body is
   * not kept. The request is the one {@linkcode NetworkClient.upload} sends for the same options.
   * The record under `options.id`, its delivery and attaching by id work as for
   * {@linkcode NetworkClient.backgroundDownload}.
   *
   * Once the record is stored, a snapshot of the whole request body is written to the library's
   * storage at once, even offline, and that snapshot is what is sent; it is a second copy of the
   * body on disk until the upload ends. The first progress update, `bytesDone: 0`, says it is
   * complete; from then on the file may change or be deleted.
   *
   * Start it from the foreground app. Any reply ends the upload as `completed`, so check
   * `status`. A connection that fails while online is retried from the snapshot's first byte
   * only when it sent more bytes than every attempt before it; otherwise the upload fails
   * `networkError`. Offline, the upload waits. On iOS the system may resend the body itself and
   * decides when to give up. A stop from outside is not an error: the upload stays `active` and
   * the snapshot is sent again from its first byte, on Android after a dropped job only as
   * {@linkcode NetworkClient.pendingBackgroundUploads} describes. So the server can receive the
   * same request more than once; an app that needs one effect per upload sends a header its
   * server can recognise.
   * @param file Any `File` {@linkcode NetworkClient.upload} accepts.
   * @param url An absolute `http` or `https` URL.
   * @param options See {@linkcode BackgroundUploadOptions}.
   * @throws {FileSystemError} With no record left: `unsupported` where
   * {@linkcode NetworkClient.supportsBackgroundUploads} is `false`; `alreadyExists` when the id
   * still has a record; `notForeground` when the app is not the foreground app;
   * `permissionDenied` on Android when the system does not let the app run user-initiated jobs;
   * `invalidArgument` for an empty id, a bad URL, a `Directory`, a file this library did not
   * create, or an `android.notification` value that is blank, holds NUL or is not a string (on
   * both platforms); `cancelled` for an aborted signal; and the code of a snapshot that cannot
   * be written while this promise waits, such as `notFound` for a missing file. Later:
   * `networkError` when a connection fails without progress, `cancelled` after an abort or the
   * Android notification's Cancel.
   */
  backgroundUpload(
    file: File,
    url: string,
    options: BackgroundUploadOptions,
  ): Promise<BackgroundUploadResult> {
    // Read inside the guard, so a call without options rejects like every other failure.
    return guardAsync(() => {
      const { id, allowMetered, method, headers, body, mimeType, signal, onProgress, android } =
        options;

      const notification = notificationFieldsOf(android);

      return transfer(
        signal,
        onProgress,
        () => nativeOf(this).createOperation(),
        (operation, notify) =>
          nativeOf(this).backgroundUpload(
            operation,
            entryReference(nativeFileOf(file)),
            url,
            {
              id,
              allowMetered,
              method,
              headers,
              mimeType,
              multipart: multipartOf(body),
              ...notification,
            },
            notify,
          ),
      );
    });
  }

  /**
   * As {@linkcode NetworkClient.pendingBackgroundDownloads}, for background uploads: resolves `[]`
   * on a device without them, and on Android asks again for each dropped job.
   */
  pendingBackgroundUploads(): Promise<Array<BackgroundUploadRecord>> {
    return guardAsync(() => nativeOf(this).pendingBackgroundUploads());
  }

  /**
   * As {@linkcode NetworkClient.attachBackgroundDownload}, for the background upload `id`: a
   * finished upload settles with the reply's status and headers, or the stored error.
   * @param id The id given to {@linkcode NetworkClient.backgroundUpload}.
   * @param options See {@linkcode AttachBackgroundUploadOptions}.
   * @throws {FileSystemError} `notFound` for an id with no record, also on a device without
   * background uploads; otherwise the upload's own failure, as
   * {@linkcode NetworkClient.backgroundUpload}. `cancelled` after an abort, or after the user
   * pressed Cancel on the Android notification.
   */
  attachBackgroundUpload(
    id: string,
    options?: AttachBackgroundUploadOptions,
  ): Promise<BackgroundUploadResult> {
    return withAbortSignalDecidedNatively(
      options?.signal,
      () => nativeOf(this).createOperation(),
      (operation) =>
        settleTransfer(operation, options?.onProgress, (notify) =>
          nativeOf(this).attachBackgroundUpload(operation, id, notify),
        ),
    );
  }
}

function multipartOf(body: UploadBody | undefined): MultipartRequest | undefined {
  return body?.type === "multipart"
    ? { fieldName: body.fieldName, fields: body.fields }
    : undefined;
}

// Native decides cancel versus completion (ADR-0001).
function transfer<T>(
  signal: AbortSignal | undefined,
  onProgress: ((progress: ByteProgress) => void) | undefined,
  createOperation: () => TransferOperation,
  work: (
    operation: TransferOperation,
    notify: ((progress: ByteProgress) => void) | undefined,
  ) => Promise<T>,
): Promise<T> {
  return withAbortSignal(
    signal,
    createOperation,
    (operation) => settleTransfer(operation, onProgress, (notify) => work(operation, notify)),
    "Transfer was cancelled",
  );
}

async function settleTransfer<T>(
  operation: TransferOperation,
  onProgress: ((progress: ByteProgress) => void) | undefined,
  work: (notify: ((progress: ByteProgress) => void) | undefined) => Promise<T>,
): Promise<T> {
  try {
    return await withProgressGate(onProgress, work);
  } catch (error) {
    throw transferError(error, operation);
  }
}

function nativeOf(client: NetworkClient): NetworkSpec {
  // Only the constructor defines the symbol, always with a NetworkSpec; foreign objects and copies
  // read undefined.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the constructor defines the symbol
  const native = readSlot(client as Attached, NATIVE_NETWORK);

  if (native === undefined) {
    throw new TypeError("Expected the Network exported by react-native-nitro-file-manager");
  }

  return native;
}

// Not a private field, so a plain-object Jest mock still matches the public type.
const NATIVE_NETWORK = Symbol("nativeNetwork");

type Attached = { readonly [NATIVE_NETWORK]?: NetworkSpec };
