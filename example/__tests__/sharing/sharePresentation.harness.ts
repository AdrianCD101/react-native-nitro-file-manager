import { Platform } from "react-native";
import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File, ShareOptions } from "react-native-nitro-file-manager";
import { SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * N6, AS-15 / AS-16 / AS-17 (payload half): what the library hands the OS is recorded by
 * `SharingTestHooks.lastSharePresentation`, at the point the presentation counter increments.
 * `declineNextSharePresentation()` makes the platform step behave as if the system declined,
 * so no sheet or chooser is ever shown; each share rejects `ioError` after the record is
 * taken. Whether a recipient honours a subject or text is OS behaviour and is not asserted, and
 * neither is whether the sheet hides an excluded activity type (AS-23 checks that on a real sheet).
 * Recipient display is a deferred clause. Source ASCII only, no raw NUL.
 */
const HOLD_TIMEOUT = 30_000;

const IS_IOS = Platform.OS === "ios";

const PRINT = "com.apple.UIKit.activity.Print";

const AIRDROP = "com.apple.UIKit.activity.AirDrop";

async function code(result: Promise<unknown>): Promise<string> {
  try {
    await result;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }

  throw new Error("Expected the share to reject");
}

/** Share with the presentation declined, and return the record the library took. */
async function record(files: File | Array<File>, options: ShareOptions) {
  SharingTestHooks.reset();
  SharingTestHooks.declineNextSharePresentation();
  expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(true);
  expect(await code(Sharing.share(files, options))).toBe("ioError");
  expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(false);
  expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
  const presentation = SharingTestHooks.lastSharePresentation;

  if (presentation === undefined) {
    throw new Error("expected a recorded presentation");
  }

  expect(presentation.kind).toBe("share");

  return presentation;
}

describe("N6: the share payload handed to the OS is recorded", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-presentation");
  let report: File;
  let notes: File;
  let data: File;

  beforeAll(async () => {
    report = root.createFile("report.txt");
    await report.writeText("first source\n");
    notes = root.createFile("notes.txt");
    await notes.writeText("second source\n");
    data = root.createFile("data.json");
    await data.writeText('{"n":1}\n');
  });

  it("AS-15: one file with text records the body as handed over, and no subject", async () => {
    const text = "AS-15 body\nline two \u00e9 \u65e5\u672c";
    const presentation = await record(report, { text });
    expect(presentation.text).toBe(text);
    expect(presentation.subject).toBeUndefined();
    expect(presentation.items).toEqual([{ name: "report.txt", mimeType: "text/plain" }]);
    expect(presentation.subjectWrapped).toBe(false);
    // iOS hands the attachment plus the text as activity items; Android carries text in an extra.
    expect(presentation.activityItemCount).toBe(IS_IOS ? 2 : 1);

    if (!IS_IOS) {
      expect(presentation.intentAction).toBe("android.intent.action.SEND");
      expect(presentation.intentType).toBe("text/plain");
    }
  });

  it("AS-16: one file with a subject records the subject, no body", async () => {
    const presentation = await record(report, { subject: "AS-16 subject" });
    expect(presentation.subject).toBe("AS-16 subject");
    expect(presentation.text).toBeUndefined();
    expect(presentation.items.map((item) => item.name)).toEqual(["report.txt"]);
    expect(presentation.activityItemCount).toBe(1);
    expect(presentation.subjectWrapped).toBe(IS_IOS);
  });

  it("AS-16: a batch with text and subject records every item in request order", async () => {
    const presentation = await record([report, notes], {
      text: "Batch body",
      subject: "Batch subject",
    });

    expect(presentation.items.map((item) => item.name)).toEqual(["report.txt", "notes.txt"]);
    expect(presentation.text).toBe("Batch body");
    expect(presentation.subject).toBe("Batch subject");
    expect(presentation.activityItemCount).toBe(IS_IOS ? 3 : 2);

    if (!IS_IOS) {
      expect(presentation.intentAction).toBe("android.intent.action.SEND_MULTIPLE");
      expect(presentation.intentType).toBe("text/plain");
    }
  });

  it("AS-16: a batch that repeats a file lists it twice, in order", async () => {
    const presentation = await record([report, notes, report], {});
    expect(presentation.items.map((item) => item.name)).toEqual([
      "report.txt",
      "notes.txt",
      "report.txt",
    ]);
    expect(presentation.activityItemCount).toBe(3);
    expect(presentation.text).toBeUndefined();
    expect(presentation.subject).toBeUndefined();
  });

  it("AS-17: a subject and text add no item; the subject wrapper is the first attachment", async () => {
    const presentation = await record(report, { subject: "AS-17 subject", text: "AS-17 body" });
    expect(presentation.items).toHaveLength(1);
    expect(presentation.items[0].name).toBe("report.txt");
    expect(presentation.subjectWrapped).toBe(IS_IOS);
    // iOS: the wrapped attachment plus the text. Android: one stream.
    expect(presentation.activityItemCount).toBe(IS_IOS ? 2 : 1);
  });

  it("AS-17: subject only records exactly one item and no body", async () => {
    const presentation = await record(report, { subject: "Subject only" });
    expect(presentation.items).toHaveLength(1);
    expect(presentation.activityItemCount).toBe(1);
    expect(presentation.text).toBeUndefined();
    expect(presentation.subjectWrapped).toBe(IS_IOS);
  });

  it("AS-17: a batch with a subject wraps only the first attachment and adds no item", async () => {
    const presentation = await record([report, notes], { subject: "Two files" });
    expect(presentation.items).toHaveLength(2);
    expect(presentation.activityItemCount).toBe(2);
    expect(presentation.subjectWrapped).toBe(IS_IOS);
  });

  it("a mixed-type batch records each declared type; Android widens the intent type", async () => {
    const presentation = await record([report, data], {});
    expect(presentation.items.map((item) => item.name)).toEqual(["report.txt", "data.json"]);
    expect(presentation.items[0].mimeType).toBe("text/plain");

    if (!IS_IOS) {
      expect(presentation.items[1].mimeType).toBe("application/json");
      expect(presentation.intentType).toBe("*/*");
    }
  });

  it("a plain share records no text, no subject, no wrapper and no excluded types", async () => {
    const presentation = await record(notes, {});
    expect(presentation.items).toEqual([{ name: "notes.txt", mimeType: "text/plain" }]);
    expect(presentation.text).toBeUndefined();
    expect(presentation.subject).toBeUndefined();
    expect(presentation.subjectWrapped).toBe(false);
    expect(presentation.activityItemCount).toBe(1);
    expect(presentation.excludedActivityTypes).toBeUndefined();
  });

  it("AS-23: iOS hands the excluded activity types to the sheet in order; Android ignores them", async () => {
    const presentation = await record(report, {
      text: "AS-23 body",
      ios: { excludedActivityTypes: [PRINT, AIRDROP] },
    });

    expect(presentation.excludedActivityTypes).toEqual(IS_IOS ? [PRINT, AIRDROP] : undefined);
    // Excluding activities adds no item and leaves the rest of the payload as it was.
    expect(presentation.items).toEqual([{ name: "report.txt", mimeType: "text/plain" }]);
    expect(presentation.text).toBe("AS-23 body");
    expect(presentation.activityItemCount).toBe(IS_IOS ? 2 : 1);
  });

  it("AS-23: an empty exclusion list excludes nothing", async () => {
    const presentation = await record(report, { ios: { excludedActivityTypes: [] } });
    expect(presentation.excludedActivityTypes).toBeUndefined();
    expect(presentation.activityItemCount).toBe(1);
  });

  it("records nothing before a presentation, after reset, or for a request that never presents", async () => {
    SharingTestHooks.reset();
    expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
    await record(report, { text: "one" });
    SharingTestHooks.reset();
    expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(false);

    const missing = FileSystem.file(`${root.uri}missing.txt`);
    expect(await code(Sharing.share(missing, { text: "never presented" }))).toBe("notFound");
    expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
  });

  it("records at presentation, not at preparation: a share parked before presentation has none", async () => {
    SharingTestHooks.reset();
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pending = code(Sharing.share(report, { text: "parked", signal: controller.signal }));

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      expect(held.stage).toBe("before-presentation");
      expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
      expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
      controller.abort();
      expect(await pending).toBe("cancelled");
    } finally {
      SharingTestHooks.releaseHold();
    }

    expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
  });

  it("a later presentation replaces the earlier record", async () => {
    const first = await record(report, { subject: "earlier" });
    expect(first.subject).toBe("earlier");
    SharingTestHooks.declineNextSharePresentation();
    expect(await code(Sharing.share(notes, { text: "later" }))).toBe("ioError");
    expect(SharingTestHooks.sharePresentationAttempts).toBe(2);
    const later = SharingTestHooks.lastSharePresentation;
    expect(later?.items.map((item) => item.name)).toEqual(["notes.txt"]);
    expect(later?.text).toBe("later");
    expect(later?.subject).toBeUndefined();
  });

  it("keeps no record while recording is off, as in an app without these hooks", async () => {
    SharingTestHooks.reset();
    expect(SharingTestHooks.recordsPresentations).toBe(true);
    await record(report, { text: "kept" });
    SharingTestHooks.recordsPresentations = false;

    try {
      // Turning recording off drops what was kept.
      expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
      SharingTestHooks.reset();
      SharingTestHooks.declineNextSharePresentation();
      expect(await code(Sharing.share(report, { text: "private" }))).toBe("ioError");
      // The counter still ticks; only the payload is not kept.
      expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
      expect(SharingTestHooks.lastSharePresentation).toBeUndefined();

      if (IS_IOS) {
        expect(SharingTestHooks.openInCallbacks()).toEqual([]);
      }
    } finally {
      SharingTestHooks.recordsPresentations = true;
    }

    expect(SharingTestHooks.recordsPresentations).toBe(true);
  });

  it("reset disarms a pending decline", () => {
    SharingTestHooks.reset();
    SharingTestHooks.declineNextSharePresentation();
    SharingTestHooks.reset();
    expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(false);
  });
});
