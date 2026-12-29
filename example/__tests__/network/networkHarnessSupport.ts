import { Platform } from "react-native";
import { expect } from "react-native-harness";
import type { Directory, File, FileSystemError } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection } from "../harnessSupport";
import { DigestResponseSchema, RecordedRequestsSchema } from "./fixtureServerSchemas";
import type { RecordedRequest } from "./fixtureServerSchemas";

// harness.globalSetup.mjs starts harness-server.mjs on the host; the emulator reaches the host
// at 10.0.2.2. Fixture bodies are deterministic, so every download is checked by digest.
export const HOST = Platform.OS === "android" ? "10.0.2.2" : "localhost";

// Each runner's fixture server has its own port (harness-server.mjs), so both can run at once.
const PORT = Platform.OS === "android" ? 8766 : 8765;

export const BASE = `http://${HOST}:${PORT}`;

// The same server on a second port: another origin, with the same routes and records.
export const OTHER_ORIGIN = `http://${HOST}:${Platform.OS === "android" ? 8768 : 8767}`;

// "Accept-Encoding" is one the library sends too.
export const CALLER_HEADERS = {
  Authorization: "Bearer secret",
  "Proxy-Authorization": "Basic secret",
  Cookie: "session=secret",
  "User-Agent": "caller-agent",
  "X-Api-Key": "secret",
  "Accept-Encoding": "gzip",
};

export function redirectTo(
  target: string,
  { origin = BASE, record, cookie }: { origin?: string; record?: string; cookie?: boolean } = {},
): string {
  const recording = record === undefined ? "" : `&record=${record}`;
  const setting = cookie === true ? "&cookie=1" : "";

  return `${origin}/redirect-to?status=302&url=${encodeURIComponent(target)}${recording}${setting}`;
}

export function expectCallerHeaders(request: RecordedRequest | undefined): void {
  for (const [name, value] of Object.entries(CALLER_HEADERS)) {
    expect(request?.headers[name.toLowerCase()]).toBe(value);
  }
}

export function expectNoCallerHeaders(request: RecordedRequest | undefined): void {
  const { "Accept-Encoding": _encoding, "User-Agent": callerAgent, ...callerOnly } = CALLER_HEADERS;

  expect(request?.headers["accept-encoding"]).toBe("identity");
  expect(request?.headers["user-agent"]).not.toBe(callerAgent);

  for (const name of Object.keys(callerOnly)) {
    expect(request?.headers[name.toLowerCase()]).toBeUndefined();
  }
}

// A port nothing listens on.
export const CLOSED = `http://${HOST}:1`;

export const PARTIAL_PREFIX = ".nfm-download-";

const HOLD_TIMEOUT_MS = 15_000;

export function fixtureByte(index: number, version = 0): number {
  return (index * 31 + 7 + version * 101) & 0xff;
}

// query selects a version, as the download URL did.
export async function digestOf(size: number, query = ""): Promise<string> {
  const response = await fetch(`${BASE}/fixture/${size}?digest=1&${query}`);

  return parse(DigestResponseSchema, await response.json()).sha256;
}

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

// Oldest first.
export async function recorded(id: string): Promise<Array<RecordedRequest>> {
  const response = await fetch(`${BASE}/requests/${encodeURIComponent(id)}`);

  return parse(RecordedRequestsSchema, await response.json());
}

export async function partialsIn(folder: Directory): Promise<Array<File>> {
  const entries = await folder.list();

  return entries.flatMap((entry) =>
    !entry.isDirectory && entry.basename.startsWith(PARTIAL_PREFIX) ? [entry] : [],
  );
}

export async function namesIn(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

// The hold makes the abort land mid-transfer without timing.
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

// An abort that arrives after the transfer finished must not undo it.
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

// Made the way every runtime supports.
export function abortedSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort();

  return controller.signal;
}

// Driven by a timer rather than AbortSignal.timeout.
export function deadlineSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort();
  }, ms);

  return controller.signal;
}

export function recordId(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
