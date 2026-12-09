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
 * Downloads into and uploads from the filesystem over plain HTTP, exposed as the `Network` root.
 * A transfer moves one file's bytes between a local file and one URL. Retries, authentication
 * refresh and server-specific upload protocols stay with the app, which passes `headers` per
 * request. Redirects are followed within the URL's origin; one to another scheme, host or port is
 * not, so `headers` and an upload's body never reach a server the app did not name. Background
 * transfers on iOS are the exception: the system follows their redirects itself. Certificates are
 * validated and the platform's idle timeouts apply; none of these has an option. A started transfer runs until it settles even when the app
 * drops every reference to its promise. A background download or upload also outlives the app's
 * process.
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
   * GET `url` into `to` and resolve with the downloaded file. The body goes to a partial file in
   * the destination's folder and is swapped in when complete, so a stopped or failed download
   * leaves an existing file untouched. A reply outside 2xx writes nothing.
   * @param url An absolute `http` or `https` URL.
   * @param to A `File` is the exact destination. A `Directory` gets a file named from the reply's
   * `Content-Disposition`, then the last segment of the final URL's path, then `download`.
   * Any destination `copy` can write to, Android picked folders included.
   * @param options Headers, `overwrite`, `resumable`, cancellation and progress; see
   * {@linkcode DownloadOptions}.
   * @throws {FileSystemError} `httpError` with `status` for a reply outside 2xx, a redirect to
   * another origin included; `networkError`
   * when the server cannot be reached or the connection fails; `cancelled` after an abort;
   * `alreadyExists` without `overwrite`, `isADirectory` for a folder in the way and `notFound`
   * for a missing parent folder; `invalidArgument` for a bad URL or a destination this library
   * did not create. A `resumable` download that kept its partial file sets `resumeData`.
   */
  download(url: string, to: File | Directory, options?: DownloadOptions): Promise<File> {
    return transfer(
      options?.signal,
      options?.onProgress,
      () => nativeOf(this).createOperation(),
      async (operation, notify) =>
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
          ),
        ),
    );
  }

  /**
   * Continue a download that kept its partial file, from the `resumeData` of its
   * `FileSystemError`. A resumed request asks for the missing bytes with `Range` and
   * `If-Range`, so a file that changed on the server starts over instead of being spliced. It
   * starts over instead, sending neither, when the first reply had no `ETag` or
   * `Last-Modified` or the partial file is gone, and also when the server sends the whole
   * file. A resumed download is always resumable: a failure keeps the partial file and sets
   * `resumeData` again. `If-Range` needs a strong validator (RFC 9110), so a weak `ETag` counts
   * as none and `Last-Modified` is used.
   * @param resumeData The `FileSystemError.resumeData` of the stopped download.
   * @param options A new URL or headers, cancellation and progress; see
   * {@linkcode ResumeDownloadOptions}.
   * @throws {FileSystemError} As {@linkcode NetworkClient.download}; `invalidArgument` for resume
   * data that is malformed or came from the other platform.
   */
  resumeDownload(resumeData: string, options?: ResumeDownloadOptions): Promise<File> {
    return transfer(
      options?.signal,
      options?.onProgress,
      () => nativeOf(this).createOperation(),
      async (operation, notify) =>
        File.fromNative(
          await nativeOf(this).resumeDownload(
            operation,
            resumeData,
            { url: options?.url, headers: options?.headers },
            notify,
          ),
        ),
    );
  }

  /**
   * Delete the partial file that `resumeData` names. Nothing else removes partial files. A
   * second call, or a call after the download was resumed to completion, does nothing.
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
   * @param options Method, headers, body shape, content type, cancellation and progress; see
   * {@linkcode UploadOptions}.
   * @throws {FileSystemError} `notFound` for a missing file; `networkError` when the server
   * cannot be reached, the connection fails or the reply's body is larger than 16 MiB; `cancelled` after an abort; `invalidArgument`
   * for a bad URL, a `Directory`, or a file this library did not create.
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
   * killed, and resolve with the downloaded file. The library stores a record under
   * `options.id` before the transfer begins. The record holds the outcome until this promise or
   * {@linkcode NetworkClient.attachBackgroundDownload} hands it to the app; then the id is free
   * again. After a JS reload or a relaunch this promise is gone, so the app attaches by id.
   *
   * The app must be the foreground app. A stop from outside (the system, low memory, a reboot,
   * the app switcher) is not an error: the download stays `active` and continues. On Android, a
   * download whose job the system dropped continues only after the app, as the foreground app,
   * loads this library again, calls {@linkcode NetworkClient.pendingBackgroundDownloads}, or
   * attaches to it with {@linkcode NetworkClient.attachBackgroundDownload}; if the system refuses
   * the new job, the download stays `active` and the next such call asks again. A reply
   * outside 2xx, a destination problem and a connection that fails without progress end it as
   * `failed`.
   * @param url An absolute `http` or `https` URL.
   * @param to A `File` is the exact destination. A `Directory` gets a file named as
   * {@linkcode NetworkClient.download} names it. The destination must be inside the app's own
   * storage; move the file to a picked folder after it arrives.
   * @param options The id, headers, `overwrite`, `allowMetered`, cancellation, progress and the
   * Android notification's words; see {@linkcode BackgroundDownloadOptions}.
   * @throws {FileSystemError} Before anything starts, and with no record left: `unsupported`
   * where {@linkcode NetworkClient.supportsBackgroundDownloads} is `false`; `alreadyExists`
   * when the id still has a record, or the destination file exists without `overwrite`;
   * `notForeground` when the app is not the foreground app; `permissionDenied` on Android when
   * the system does not let the app run user-initiated jobs; `invalidArgument` for a destination
   * outside the app's storage, an empty id, a bad URL, or an `android.notification` value that is
   * blank, holds NUL or is not a string (on both platforms); `cancelled` for an aborted signal. Later, as
   * {@linkcode NetworkClient.download}: `httpError` with `status`, `networkError`,
   * `cancelled`, `alreadyExists`, `isADirectory`, `notFound`.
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
   * List the background downloads the library still holds: one record for each download that
   * still runs or whose outcome has not reached the app. Call it at launch to find downloads
   * to attach to. On a device without background downloads it resolves `[]`. On Android, called
   * by the foreground app, it also asks the system for a new job for each `active` download
   * whose job was dropped.
   */
  pendingBackgroundDownloads(): Promise<Array<BackgroundDownloadRecord>> {
    return guardAsync(() => nativeOf(this).pendingBackgroundDownloads());
  }

  /**
   * Join the background download `id` and settle with its outcome. A finished download
   * settles at once: it resolves with the file, or rejects with the stored error. A download
   * that still runs keeps the promise pending and reports progress until it ends. Several
   * promises may wait on one id; all settle with the same outcome. Once the outcome is
   * delivered the record is gone. On Android, an attach by the foreground app to a download that
   * still runs also asks the system for a new job for each `active` download whose job was
   * dropped.
   * @param id The id given to {@linkcode NetworkClient.backgroundDownload}.
   * @param options Cancellation and progress; see {@linkcode AttachBackgroundDownloadOptions}.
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
   * killed, and resolve with the reply's status and headers, for any status. The request is the
   * one {@linkcode NetworkClient.upload} sends for the same options. The reply's body is not
   * kept.
   *
   * The library stores a record under `options.id` first, then writes a snapshot of the whole
   * request body, the file's bytes or the finished multipart form, into its own storage, and
   * sends that snapshot. The first progress update, `bytesDone: 0`, says the snapshot is
   * complete; from then on the file may change or be deleted. The snapshot is written as soon as
   * the upload starts, also offline, and costs a second copy of the body on disk until the upload
   * ends. The record then holds only the reply's status and headers, or the error, until this
   * promise or {@linkcode NetworkClient.attachBackgroundUpload} hands it to the app; then the id
   * is free again. After a JS reload or a relaunch this promise is gone, so the app attaches by id.
   *
   * The app must be the foreground app. Any reply ends the upload, whatever its status: the
   * record is `completed`, which says that a reply arrived, so check `status`. A connection
   * that fails while the device is online is followed by another attempt from the first byte
   * of the snapshot only when it sent more bytes than every attempt before it; otherwise the
   * upload fails `networkError`. Being offline is not an attempt: the upload waits. On iOS the
   * system may send the body again by itself, and then it decides when to give up. A stop from
   * outside (the system, low memory, a reboot, the app switcher) is not an error: the upload
   * stays `active` and the snapshot is sent again from its first byte; on Android, for a job the
   * system dropped, only after the app, as the foreground app, loads this library again, calls
   * {@linkcode NetworkClient.pendingBackgroundUploads}, or attaches to it with
   * {@linkcode NetworkClient.attachBackgroundUpload}, best effort as for a download. So the
   * server can receive the same request more than once; an app that needs one effect per
   * upload sends a header its server can recognise.
   * @param file Any `File` {@linkcode NetworkClient.upload} accepts.
   * @param url An absolute `http` or `https` URL.
   * @param options The id, `allowMetered`, method, headers, body shape, content type,
   * cancellation, progress and the Android notification's words; see
   * {@linkcode BackgroundUploadOptions}.
   * @throws {FileSystemError} With no record left: `unsupported` where
   * {@linkcode NetworkClient.supportsBackgroundUploads} is `false`; `alreadyExists` when the id
   * still has a record; `notForeground` when the app is not the foreground app;
   * `permissionDenied` on Android when the system does not let the app run user-initiated jobs;
   * `invalidArgument` for an empty id, a bad URL, a `Directory`, a file this library did not
   * create, or an `android.notification` value that is blank, holds NUL or is not a string (on
   * both platforms); `cancelled` for an
   * aborted signal; and the code of a snapshot that cannot be written while this promise
   * waits, such as `notFound` for a missing file. Later: `networkError` when a connection
   * fails without progress, `cancelled` after an abort or the Android notification's Cancel.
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
   * List the background uploads the library still holds: one record for each upload that
   * still runs or whose outcome has not reached the app. Call it at launch to find uploads to
   * attach to. On a device without background uploads it resolves `[]`. On Android, called by
   * the foreground app, it also asks the system for a new job for each `active` upload whose job
   * was dropped.
   */
  pendingBackgroundUploads(): Promise<Array<BackgroundUploadRecord>> {
    return guardAsync(() => nativeOf(this).pendingBackgroundUploads());
  }

  /**
   * Join the background upload `id` and settle with its outcome. A finished upload settles at
   * once: it resolves with the reply's status and headers, or rejects with the stored error. An
   * upload that still runs keeps the promise pending and reports progress until it ends.
   * Several promises may wait on one id; all settle with the same outcome. Once the outcome is
   * delivered the record is gone. On Android, an attach by the foreground app to an upload that
   * still runs also asks the system for a new job for each `active` upload whose job was
   * dropped.
   * @param id The id given to {@linkcode NetworkClient.backgroundUpload}.
   * @param options Cancellation and progress; see {@linkcode AttachBackgroundUploadOptions}.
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

/** The native multipart options of an upload body; none for a binary body. */
function multipartOf(body: UploadBody | undefined): MultipartRequest | undefined {
  return body?.type === "multipart"
    ? { fieldName: body.fieldName, fields: body.fields }
    : undefined;
}

/**
 * Runs one transfer under a hidden native operation: native decides cancel versus completion
 * (ADR-0001), progress stops at settlement, and a rejection gets the operation's status and
 * resume data.
 */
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

/** Gates progress at settlement and attaches what `operation` recorded to a rejection. */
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
  // SAFETY: only the constructor defines the symbol, always with a NetworkSpec; foreign objects and copies read undefined.
  const native = readSlot(client as Attached, NATIVE_NETWORK);

  if (native === undefined) {
    throw new TypeError("Expected the Network exported by react-native-nitro-file-manager");
  }

  return native;
}

/** Kept off the class so the public type has no private members and the Jest mock can be a plain object. */
const NATIVE_NETWORK = Symbol("nativeNetwork");

type Attached = { readonly [NATIVE_NETWORK]?: NetworkSpec };
