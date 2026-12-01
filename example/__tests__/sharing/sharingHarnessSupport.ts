import { FileSystemError } from "react-native-nitro-file-manager";
import { SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

/** Helpers for the sharing Harness suites. Source ASCII only. */

/** Every batch id in the share cache, read from its persisted record. */
export async function batchIds(): Promise<Array<string>> {
  return (await SharingTestHooks.listBatches()).map((record) => record.id);
}

/** The batch ids in the share cache that `before` did not list. */
export async function newBatches(before: Array<string>): Promise<Array<string>> {
  return (await batchIds()).filter((id) => !before.includes(id));
}

/** Reports an early share rejection directly instead of waiting for the hold to time out. */
export function awaitShareHeld(pending: Promise<unknown>, timeoutMs: number) {
  const settledFirst = pending.then(() => {
    throw new Error("the share settled before it reached the hold");
  });

  return Promise.race([SharingTestHooks.awaitHold(timeoutMs), settledFirst]);
}

export interface Settlement {
  /** `fulfilled`, or the FileSystemError code, or the rejection as a string. */
  outcome: string;
  /** The rejection message, or empty when the request fulfilled. */
  message: string;
  settlements: number;
}

/** Awaits the request and counts every settlement callback it delivers. */
export async function settle(request: Promise<unknown>): Promise<Settlement> {
  let settlements = 0;
  let outcome = "";
  let message = "";

  await request.then(
    () => {
      settlements += 1;
      outcome = "fulfilled";
    },
    (cause: unknown) => {
      settlements += 1;
      outcome = cause instanceof FileSystemError ? cause.code : String(cause);
      message = cause instanceof Error ? cause.message : String(cause);
    },
  );

  return { message, outcome, settlements };
}
