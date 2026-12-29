import { FileSystemError } from "../errors/FileSystemError";
import type { NetworkClient } from "../NetworkClient";
import type { BackgroundDownloadRecord } from "../types/BackgroundDownloadRecord";
import type { BackgroundUploadRecord } from "../types/BackgroundUploadRecord";
import type { ByteProgress } from "../types/ByteProgress";
import { mockAsync, mockCancellableAsync } from "./mockMethod";

/**
 * The {@linkcode NetworkClient} mock. `supportsBackgroundDownloads` and
 * `supportsBackgroundUploads` are writable here, so a test can play a device without them.
 */
export type MockNetwork = Omit<
  jest.Mocked<NetworkClient>,
  "supportsBackgroundDownloads" | "supportsBackgroundUploads"
> & {
  supportsBackgroundDownloads: boolean;
  supportsBackgroundUploads: boolean;
};

/**
 * Fresh {@linkcode NetworkClient} mock, with no network or disk I/O. `download`,
 * `resumeDownload`, `upload`, `backgroundDownload` and `backgroundUpload` reject `cancelled`
 * for an aborted signal and are otherwise unconfigured; configure them with `mockResolvedValue`,
 * or {@linkcode replayTransfer} to play progress first. `attachBackgroundDownload`,
 * `attachBackgroundUpload` and `discardResumeData` are unconfigured, and the attach methods leave
 * an aborted signal to their configured behavior, as the real ones leave it to native. The
 * `supports*` flags are `true`, and the `pending*` methods resolve `[]`.
 */
export function createMockNetwork(): MockNetwork {
  return {
    supportsBackgroundDownloads: true,
    backgroundDownload: mockCancellableAsync<NetworkClient["backgroundDownload"]>(
      "Network.backgroundDownload",
      (_url, _to, options) => options.signal,
    ),
    pendingBackgroundDownloads: jest
      .fn<Promise<Array<BackgroundDownloadRecord>>, []>(async () => [])
      .mockName("Network.pendingBackgroundDownloads"),
    attachBackgroundDownload: mockAsync<NetworkClient["attachBackgroundDownload"]>(
      "Network.attachBackgroundDownload",
    ),
    download: mockCancellableAsync<NetworkClient["download"]>(
      "Network.download",
      (_url, _to, options) => options?.signal,
    ),
    resumeDownload: mockCancellableAsync<NetworkClient["resumeDownload"]>(
      "Network.resumeDownload",
      (_resumeData, options) => options?.signal,
    ),
    discardResumeData: mockAsync<NetworkClient["discardResumeData"]>("Network.discardResumeData"),
    upload: mockCancellableAsync<NetworkClient["upload"]>(
      "Network.upload",
      (_file, _url, options) => options?.signal,
    ),
    supportsBackgroundUploads: true,
    backgroundUpload: mockCancellableAsync<NetworkClient["backgroundUpload"]>(
      "Network.backgroundUpload",
      (_file, _url, options) => options.signal,
    ),
    pendingBackgroundUploads: jest
      .fn<Promise<Array<BackgroundUploadRecord>>, []>(async () => [])
      .mockName("Network.pendingBackgroundUploads"),
    attachBackgroundUpload: mockAsync<NetworkClient["attachBackgroundUpload"]>(
      "Network.attachBackgroundUpload",
    ),
  };
}

/** What {@linkcode replayTransfer} plays before it settles. */
export interface MockTransfer<T> {
  /** Given to `onResumeData` before the progress, as a resumable download does. */
  resumeData?: string;
  /** Updates delivered to `onProgress` in order, one per microtask, before the transfer settles. */
  progress?: Array<ByteProgress>;
  /** The value the transfer resolves with after the progress. */
  result?: T;
  /** The failure the transfer rejects with after the progress; wins over `result`. */
  error?: Error;
}

/**
 * Play a transfer for a configured {@linkcode createMockNetwork} method as the real root does: an
 * aborted signal starts nothing, an abort during the progress rejects `cancelled` and stops the
 * updates, and nothing is delivered after settling. For the attach methods it plays a transfer
 * that still runs, which an aborted signal cancels.
 *
 * @example
 * Network.download.mockImplementation((_url, _to, options) =>
 *   replayTransfer(options, {
 *     progress: [{ bytesDone: 5, totalBytes: 10 }, { bytesDone: 10, totalBytes: 10 }],
 *     result: createMockFile("file:///cache/report.pdf"),
 *   }),
 * );
 */
export async function replayTransfer<T>(
  options:
    | {
        signal?: AbortSignal;
        onProgress?: (progress: ByteProgress) => void;
        onResumeData?: (resumeData: string) => void;
      }
    | undefined,
  transfer: MockTransfer<T>,
): Promise<T> {
  const signal = options?.signal;

  if (transfer.resumeData !== undefined) {
    requireActive(signal);
    await Promise.resolve();
    requireActive(signal);
    options?.onResumeData?.(transfer.resumeData);
  }

  for (const progress of transfer.progress ?? []) {
    requireActive(signal);
    await Promise.resolve();
    requireActive(signal);
    options?.onProgress?.(progress);
  }

  await Promise.resolve();
  requireActive(signal);

  if (transfer.error !== undefined) {
    throw transfer.error;
  }

  if (transfer.result === undefined) {
    throw new Error(
      "react-native-nitro-file-manager/mock: replayTransfer needs a result or an error",
    );
  }

  return transfer.result;
}

function requireActive(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new FileSystemError("cancelled", "Transfer was cancelled");
  }
}

/** Consumer replacement for Network; reset with {@linkcode createMockNetwork}. */
export const Network = createMockNetwork();
