import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File, ShareResult } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";
import {
  array,
  boolean,
  nullable,
  number,
  object,
  optional,
  parse,
  picklist,
  string,
} from "valibot";
import type { InferOutput } from "valibot";

// `HarnessShareReceiver` is steered by `control.json` and writes `result.json`.
export const RECEIVER = "com.nitrofilemanagerexample/.HarnessShareReceiver";

const DAY_MS = 24 * 60 * 60 * 1000;

const NO_FOREGROUND_MESSAGE = "The app must be in the foreground; wait for AppState 'active'";

/** How long `shareToReceiver` retries that refusal. Focus came back within 60 ms in the logs. */
const FOCUS_RETURN_MS = 2000;

const RETRY_DELAY_MS = 20;

export interface ReceiverControl {
  /** Wait this long before the first read. */
  readDelayMs?: number;
  /** Read every stream a second time after this wait. */
  rereadAfterMs?: number;
  /** Keep a descriptor per stream open after the Activity finishes, until `release` or this long. */
  holdMs?: number;
  /** Ends a hold early. */
  release?: boolean;
}

const receivedStreamSchema = object({
  uri: string(),
  name: string(),
  mime: nullable(string()),
  size: optional(number()),
  sha256: optional(string()),
  savedPath: optional(string()),
  error: optional(string()),
  reread: optional(object({ sha256: optional(string()), error: optional(string()) })),
});

export type ReceivedStream = InferOutput<typeof receivedStreamSchema>;

const receivedShareSchema = object({
  phase: picklist(["arrived", "done"]),
  action: string(),
  type: nullable(string()),
  clipItems: number(),
  text: nullable(string()),
  subject: nullable(string()),
  holding: optional(boolean()),
  error: optional(string()),
  streams: array(receivedStreamSchema),
});

export type ReceivedShare = InferOutput<typeof receivedShareSchema>;

const directory = () => FileSystem.directory(`${FileSystem.cacheDirectory}harness-received/`);

/** Call before each share, and after releasing any hold. */
export async function resetReceiver(): Promise<void> {
  const received = directory();

  await received.remove({ idempotent: true });
  received.create();
}

export async function writeControl(control: ReceiverControl): Promise<void> {
  const received = directory();

  if (!received.exists) {
    received.create();
  }

  await FileSystem.file(`${directory().uri}control.json`).writeText(JSON.stringify(control));
}

const resultFile = () =>
  FileSystem.file(`${FileSystem.cacheDirectory}harness-received/result.json`);

/** [file] lets a polling caller reuse one File across reads. */
export async function readReceived(file: File = resultFile()): Promise<ReceivedShare | undefined> {
  if (!file.exists) {
    return undefined;
  }

  // A partial write from the receiver fails JSON.parse or the schema and reads as not yet received.
  try {
    return parse(receivedShareSchema, JSON.parse(await file.text()));
  } catch {
    return undefined;
  }
}

export async function awaitReceived(
  phase: ReceivedShare["phase"],
  timeoutMs = 20_000,
): Promise<ReceivedShare> {
  let latest: ReceivedShare | undefined;
  const deadline = Date.now() + timeoutMs;
  // One File for the wait: a new one per pass held JNI global references until Hermes GC.
  const file = resultFile();

  // No timers: React Native pauses them while the receiver Activity is on top.
  while (Date.now() < deadline) {
    latest = await readReceived(file);

    if (latest !== undefined && (phase === "arrived" || latest.phase === "done")) {
      break;
    }
  }

  if (latest === undefined) {
    throw new Error(`the receiver never reached ${phase}`);
  }

  return latest;
}

export function savedCopy(received: ReceivedShare, index: number): File {
  const path = received.streams[index]?.savedPath;

  if (path === undefined) {
    throw new Error(`stream ${index} was not saved: ${received.streams[index]?.error}`);
  }

  return FileSystem.file(`${directory().uri}${path}`);
}

/** Retries the presenter check's refusal while focus returns from the receiver (ADR 0002). */
export async function shareToReceiver(
  files: File | Array<File>,
  options: { text?: string; subject?: string; signal?: AbortSignal } = {},
): Promise<ShareResult> {
  const deadline = Date.now() + FOCUS_RETURN_MS;

  for (;;) {
    SharingTestHooks.scriptNextShareTarget(RECEIVER);

    try {
      return await Sharing.share(files, options);
    } catch (error) {
      const refused =
        error instanceof FileSystemError &&
        error.code === "notForeground" &&
        error.message.includes(NO_FOREGROUND_MESSAGE);

      if (!refused || Date.now() >= deadline) {
        throw error;
      }
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, RETRY_DELAY_MS);
    });
  }
}

/** Chains native reads: React Native pauses timers while the receiver is on top. */
export async function awaitGateFree(timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (await PickerTestHooks.hasPresentation()) {
    if (Date.now() >= deadline) {
      throw new Error("the presentation gate never freed");
    }
  }
}

/** Remove every presented batch, as a much later share's sweep would. */
export async function sweepPresented(): Promise<void> {
  await SharingTestHooks.sweep(Date.now() + 2 * DAY_MS);
}
