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

/**
 * N1 support (Android). `HarnessShareReceiver` is started directly by
 * `SharingTestHooks.scriptNextShareTarget` and records what arrived under
 * `cache/harness-received/`. The test steers it through `control.json` before the share and
 * reads `result.json` back. Source ASCII only, no raw NUL.
 */
export const RECEIVER = "com.nitrofilemanagerexample/.HarnessShareReceiver";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The presenter check's refusal when the host is not in front. */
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

const directory = () => FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-received/`);

/** Empty the receiver's directory. Call before each share, and after releasing any hold. */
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

  await FileSystem.createFile(`${directory().uri}control.json`).writeText(JSON.stringify(control));
}

const resultFile = () =>
  FileSystem.createFile(`${FileSystem.cacheDirectory}harness-received/result.json`);

/** Read the receiver's result. [file] lets a polling caller reuse one File across reads. */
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
  // One File for the whole wait. A new File and Directory per pass made thousands of entry
  // objects a second, each holding JNI global references until Hermes collected it.
  const file = resultFile();

  // No timers here. While the receiver Activity is on top, MainActivity is paused and React
  // Native pauses its timers (setTimeout and waitUntil's interval) until the receiver finishes, so
  // the 'arrived' phase can only be observed by chaining native reads.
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

/** The receiver's saved copy of stream `index`. */
export function savedCopy(received: ReceivedShare, index: number): File {
  const path = received.streams[index]?.savedPath;

  if (path === undefined) {
    throw new Error(`stream ${index} was not saved: ${received.streams[index]?.error}`);
  }

  return FileSystem.createFile(`${directory().uri}${path}`);
}

/**
 * Script the next share to the receiver and share. Resolves with the share's result.
 *
 * When the receiver finishes, MainActivity can resume, and the previous share free the gate,
 * before Android delivers the window-focus loss the receiver caused. Focus comes back tens of
 * milliseconds later. A share started in between is refused by the presenter check, which fails
 * rather than waits (ADR 0002), so this retries that refusal alone, briefly.
 */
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
        error.code === "invalidArgument" &&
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

/**
 * Waits until no picker or share holds the presentation gate. It chains native reads because
 * React Native pauses timers while the receiver Activity is on top.
 */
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
