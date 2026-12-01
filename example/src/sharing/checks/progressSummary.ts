/**
 * The AS-7 / SH9 progress summary: types and a pure check over recorded `onProgress` events.
 * No imports, so Jest can test it without the native module. The QA driver
 * (SharingProgressChecks) and the shareProgress Harness suite use it.
 */

/** One `onProgress` event plus its arrival time in ms since `Sharing.share` was called. */
export type ProgressEvent = {
  bytesCopied: number;
  totalBytes: number | undefined;
  filesCopied: number;
  totalFiles: number;
  at: number;
};

/** What a scenario's fixtures should produce, computed from the fixture definitions. */
export type ProgressExpectation = {
  files: number;
  bytes: number;
  /** `undefined` when some source has no size estimate. */
  totalBytes: number | undefined;
};

export type ProgressSummary = {
  events: number;
  /** Arrival of the last event, in ms since the call. */
  lastEventMs: number;
  /**
   * Native emits are at least 100 ms apart except the single final one, so at most
   * `floor(lastEventMs / 100) + 2` events can arrive. JS delivery can only delay arrivals,
   * which keeps the bound valid however the callbacks are scheduled.
   */
  throttled: boolean;
  bytesMonotonic: boolean;
  filesMonotonic: boolean;
  totalFilesConstant: boolean;
  /** The constant `totalFiles`, or `varied`. */
  totalFiles: string;
  /** The constant `totalBytes` (`undefined` when unknown), or `varied`. */
  totalBytes: string;
  /** `totalBytes` is constant and equals the expected sum (or stays undefined when unknown). */
  totalBytesExpected: boolean;
  /** Some event reports every file and every byte as prepared. */
  completeReported: boolean;
  /** Arrival of the first complete event, in ms since the call. */
  completeAt: number | undefined;
  /** No event after the first complete one changes any value. */
  unchangedAfterComplete: boolean;
  /** Distinct consecutive `filesCopied` values, for example `0>1>2>3`. Observation only. */
  filesSequence: string;
};

const sameProgress = (a: ProgressEvent, b: ProgressEvent) =>
  a.bytesCopied === b.bytesCopied &&
  a.totalBytes === b.totalBytes &&
  a.filesCopied === b.filesCopied &&
  a.totalFiles === b.totalFiles;

const totalBytesText = (value: number | undefined) =>
  value === undefined ? "undefined" : String(value);

/** Pure invariant check over recorded events. Tested by Jest in unit/progressSummary.test.ts. */
export function summarizeProgress(
  events: ReadonlyArray<ProgressEvent>,
  expected: ProgressExpectation,
): ProgressSummary {
  let bytesMonotonic = events.length > 0;
  let filesMonotonic = events.length > 0;

  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1];
    const current = events[index];

    if (previous === undefined || current === undefined) {
      continue;
    }

    if (current.bytesCopied < previous.bytesCopied) {
      bytesMonotonic = false;
    }

    if (current.filesCopied < previous.filesCopied) {
      filesMonotonic = false;
    }
  }

  const fileTotals = new Set(events.map((event) => event.totalFiles));
  const byteTotals = new Set(events.map((event) => totalBytesText(event.totalBytes)));
  const totalFilesConstant = fileTotals.size === 1;
  const totalBytes = byteTotals.size === 1 ? ([...byteTotals][0] ?? "varied") : "varied";

  const completeIndex = events.findIndex(
    (event) =>
      event.totalFiles === expected.files &&
      event.filesCopied === expected.files &&
      event.bytesCopied === expected.bytes,
  );

  const complete = events[completeIndex];

  const sequence: Array<number> = [];

  for (const event of events) {
    if (sequence.at(-1) !== event.filesCopied) {
      sequence.push(event.filesCopied);
    }
  }

  const lastEventMs = events.at(-1)?.at ?? 0;

  return {
    events: events.length,
    lastEventMs,
    throttled: events.length > 0 && events.length <= Math.floor(lastEventMs / 100) + 2,
    bytesMonotonic,
    filesMonotonic,
    totalFilesConstant,
    totalFiles: totalFilesConstant ? String([...fileTotals][0]) : "varied",
    totalBytes,
    totalBytesExpected: totalBytes === totalBytesText(expected.totalBytes),
    completeReported: complete !== undefined,
    completeAt: complete?.at,
    unchangedAfterComplete:
      complete !== undefined &&
      events.slice(completeIndex + 1).every((event) => sameProgress(event, complete)),
    filesSequence: sequence.length === 0 ? "none" : sequence.join(">"),
  };
}
