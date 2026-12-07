import { Platform } from "react-native";
import { expect } from "react-native-harness";
import type { Directory, File, FileSystemError } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection } from "../harnessSupport";
import { DigestResponseSchema, RecordedRequestsSchema } from "./fixtureServerSchemas";
import type { RecordedRequest } from "./fixtureServerSchemas";

/**
 * Helpers for the network suites. `harness.globalSetup.mjs` starts `harness-server.mjs` on the
 * host for the run's runner; the simulator reaches it at `localhost`, the emulator at `10.0.2.2`. Fixture bodies are
 * deterministic (`byte(i) = (i * 31 + 7 + version * 101) & 0xff`) and the server publishes
 * their sha256, so every download is checked by digest.
 */
export const HOST = Platform.OS === "android" ? "10.0.2.2" : "localhost";

/** Each runner's fixture server has its own port (harness-server.mjs), so both can run at once. */
const PORT = Platform.OS === "android" ? 8766 : 8765;

export const BASE = `http://${HOST}:${PORT}`;

/**
 * The same fixture server on its second port (harness-server.mjs): another origin than
 * {@linkcode BASE}, with the same routes and the same records.
 */
export const OTHER_ORIGIN = `http://${HOST}:${Platform.OS === "android" ? 8768 : 8767}`;

/** A port nothing listens on. */
export const CLOSED = `http://${HOST}:1`;

/** The name prefix of a download's partial file in the destination's folder. */
export const PARTIAL_PREFIX = ".nfm-download-";

const HOLD_TIMEOUT_MS = 15_000;

export function fixtureByte(index: number, version = 0): number {
  return (index * 31 + 7 + version * 101) & 0xff;
}

/** The sha256 of fixture `size`; `query` selects a version, as the download URL did. */
export async function digestOf(size: number, query = ""): Promise<string> {
  const response = await fetch(`${BASE}/fixture/${size}?digest=1&${query}`);

  return parse(DigestResponseSchema, await response.json()).sha256;
}

/** The file exists, has the fixture's size and digest, and its last byte is the fixture's. */
export async function expectFixture(file: File, size: number, version = 0): Promise<void> {
  expect(file.exists).toBe(true);
  expect(file.size).toBe(size);
  expect(await file.hash("sha256")).toBe(await digestOf(size, `version=${version}`));

  if (size > 0) {
    const handle = file.open();

    try {
      handle.seek(size - 1);
      expect(new Uint8Array(handle.readBytes(1))[0]).toBe(fixtureByte(size - 1, version));
    } finally {
      handle.close();
    }
  }
}

/** What the server saw under `?record=<id>`, oldest first. */
export async function recorded(id: string): Promise<Array<RecordedRequest>> {
  const response = await fetch(`${BASE}/requests/${encodeURIComponent(id)}`);

  return parse(RecordedRequestsSchema, await response.json());
}

/** The partial files a download left in `folder`. */
export async function partialsIn(folder: Directory): Promise<Array<File>> {
  const entries = await folder.list();

  return entries.flatMap((entry) =>
    !entry.isDirectory && entry.basename.startsWith(PARTIAL_PREFIX) ? [entry] : [],
  );
}

/** The basenames in `folder`, sorted. */
export async function namesIn(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

/**
 * Start a transfer, let it park after its first chunk, abort it, and return its rejection. The
 * hold makes the abort land mid-transfer without timing.
 */
export async function stopTransfer<T>(
  start: (signal: AbortSignal) => Promise<T>,
): Promise<FileSystemError> {
  const controller = new AbortController();
  NetworkTestHooks.holdNextTransfer("after-first-chunk", HOLD_TIMEOUT_MS);

  try {
    const pending = start(controller.signal);
    await NetworkTestHooks.awaitTransferHold("after-first-chunk", HOLD_TIMEOUT_MS);
    controller.abort();
    NetworkTestHooks.releaseTransferHolds();

    return await rejection(pending);
  } finally {
    NetworkTestHooks.releaseTransferHolds();
  }
}

/**
 * Start a transfer, let it park once it has finished but before it settles, abort it, and return
 * what it resolves with: an abort that arrives after the transfer finished must not undo it.
 */
export async function abortAfterFinishing<T>(
  start: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  NetworkTestHooks.holdNextTransfer("before-settle", HOLD_TIMEOUT_MS);

  try {
    const pending = start(controller.signal);
    await NetworkTestHooks.awaitTransferHold("before-settle", HOLD_TIMEOUT_MS);
    controller.abort();
    NetworkTestHooks.releaseTransferHolds();

    return await pending;
  } finally {
    NetworkTestHooks.releaseTransferHolds();
  }
}

/** A signal that is already aborted, made the way every runtime supports. */
export function abortedSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort();

  return controller.signal;
}

/** A signal that aborts after `ms`, driven by a timer rather than `AbortSignal.timeout`. */
export function deadlineSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort();
  }, ms);

  return controller.signal;
}

/** A run-unique id for the server's request records. */
export function recordId(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
