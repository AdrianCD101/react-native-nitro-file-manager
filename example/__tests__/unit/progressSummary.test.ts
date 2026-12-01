import { summarizeProgress } from "../../src/sharing/checks/progressSummary";
import type { ProgressEvent } from "../../src/sharing/checks/progressSummary";

const event = (
  bytesCopied: number,
  filesCopied: number,
  at: number,
  totalBytes: number | undefined = 300,
  totalFiles = 3,
): ProgressEvent => ({ bytesCopied, totalBytes, filesCopied, totalFiles, at });

describe("summarizeProgress", () => {
  const expected = { files: 3, bytes: 300, totalBytes: 300 };

  it("accepts a monotonic, throttled, complete sequence", () => {
    const summary = summarizeProgress(
      [event(10, 0, 5), event(120, 1, 110), event(300, 3, 215), event(300, 3, 216)],
      expected,
    );

    expect(summary.bytesMonotonic).toBe(true);
    expect(summary.filesMonotonic).toBe(true);
    expect(summary.totalFilesConstant).toBe(true);
    expect(summary.totalFiles).toBe("3");
    expect(summary.totalBytes).toBe("300");
    expect(summary.totalBytesExpected).toBe(true);
    expect(summary.completeReported).toBe(true);
    expect(summary.completeAt).toBe(215);
    expect(summary.unchangedAfterComplete).toBe(true);
    expect(summary.throttled).toBe(true);
    expect(summary.filesSequence).toBe("0>1>3");
  });

  it("flags decreasing bytes or files", () => {
    const bytes = summarizeProgress([event(120, 1, 0), event(100, 1, 200)], expected);
    expect(bytes.bytesMonotonic).toBe(false);
    expect(bytes.filesMonotonic).toBe(true);
    const files = summarizeProgress([event(100, 2, 0), event(120, 1, 200)], expected);
    expect(files.filesMonotonic).toBe(false);
  });

  it("flags varying totals and a wrong byte total", () => {
    const varied = summarizeProgress(
      [event(10, 0, 0, 300, 3), event(20, 0, 200, 301, 4)],
      expected,
    );

    expect(varied.totalFilesConstant).toBe(false);
    expect(varied.totalFiles).toBe("varied");
    expect(varied.totalBytes).toBe("varied");
    expect(varied.totalBytesExpected).toBe(false);
    const wrong = summarizeProgress([event(300, 3, 0, 299)], expected);
    expect(wrong.totalBytesExpected).toBe(false);
  });

  it("expects an undefined total to stay undefined", () => {
    const unknown = { files: 3, bytes: 300, totalBytes: undefined };

    // Built literally: a default parameter would replace an explicit undefined total.
    const unsized: ProgressEvent = {
      bytesCopied: 300,
      totalBytes: undefined,
      filesCopied: 3,
      totalFiles: 3,
      at: 0,
    };

    const summary = summarizeProgress([unsized], unknown);

    expect(summary.totalBytes).toBe("undefined");
    expect(summary.totalBytesExpected).toBe(true);
    expect(summarizeProgress([event(300, 3, 0, 300)], unknown).totalBytesExpected).toBe(false);
  });

  it("flags more events than the 100 ms throttle allows", () => {
    const burst = [event(10, 0, 0), event(20, 0, 1), event(30, 0, 2), event(40, 0, 3)];
    expect(summarizeProgress(burst, expected).throttled).toBe(false);
  });

  it("flags a change after the complete report and a missing complete report", () => {
    const changed = summarizeProgress([event(300, 3, 0), event(300, 2, 150)], expected);
    expect(changed.unchangedAfterComplete).toBe(false);
    expect(summarizeProgress([event(200, 2, 0)], expected).completeReported).toBe(false);
    expect(summarizeProgress([], expected).bytesMonotonic).toBe(false);
  });
});
