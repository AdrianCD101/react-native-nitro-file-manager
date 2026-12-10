// No imports, so Jest can test it without the native module.

export type ProgressEvent = {
  bytesDone: number;
  totalBytes: number | undefined;
  filesDone: number;
  totalFiles: number;
  at: number;
};

export type ProgressExpectation = {
  files: number;
  bytes: number;
  // `undefined` when some source has no size estimate.
  totalBytes: number | undefined;
};

export type ProgressSummary = {
  events: number;
  lastEventMs: number;
  // Native emits are at least 100 ms apart except the final one, so at most
  // `floor(lastEventMs / 100) + 2` events can arrive.
  throttled: boolean;
  bytesMonotonic: boolean;
  filesMonotonic: boolean;
  totalFilesConstant: boolean;
  totalFiles: string;
  totalBytes: string;
  totalBytesExpected: boolean;
  completeReported: boolean;
  completeAt: number | undefined;
  unchangedAfterComplete: boolean;
  // Observation only.
  filesSequence: string;
};

const sameProgress = (a: ProgressEvent, b: ProgressEvent) =>
  a.bytesDone === b.bytesDone &&
  a.totalBytes === b.totalBytes &&
  a.filesDone === b.filesDone &&
  a.totalFiles === b.totalFiles;

const totalBytesText = (value: number | undefined) =>
  value === undefined ? "undefined" : String(value);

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

    if (current.bytesDone < previous.bytesDone) {
      bytesMonotonic = false;
    }

    if (current.filesDone < previous.filesDone) {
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
      event.filesDone === expected.files &&
      event.bytesDone === expected.bytes,
  );

  const complete = events[completeIndex];

  const sequence: Array<number> = [];

  for (const event of events) {
    if (sequence.at(-1) !== event.filesDone) {
      sequence.push(event.filesDone);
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
