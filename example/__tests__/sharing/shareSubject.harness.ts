import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  waitUntil,
} from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";

/**
 * AS-17 (staging half): a subject, and text, add no attachment. On iOS the first
 * staged URL is wrapped in `SharingSubjectItemSource`; the wrapper carries the URL
 * it wraps and a subject, so the staged batch must hold exactly one attachment
 * directory per source file and nothing for the subject or text. The batch is read
 * at the `before-presentation` hold, after every attachment is copied and before the
 * sheet is asked for, and then aborted; no share sheet is shown. The item list the
 * sheet itself receives is not observable without a record-only presentation seam.
 * Source ASCII only.
 */
const HOLD_TIMEOUT = 30_000;

async function batchEntries(
  uri: string,
): Promise<{ directories: Array<string>; others: Array<string> }> {
  const entries = await FileSystem.createDirectory(uri).list();
  const directories = entries.filter((entry) => entry.isDirectory).map((entry) => entry.basename);
  const others = entries.filter((entry) => !entry.isDirectory).map((entry) => entry.basename);

  return { directories: directories.sort(), others: others.sort() };
}

async function childNames(uri: string): Promise<Array<string>> {
  return (await FileSystem.createDirectory(uri).list()).map((entry) => entry.basename).sort();
}

/** Share, park at the armed batch, read the staged layout, then abort and confirm cleanup. */
async function stagedLayout(
  files: File | Array<File>,
  options: { text?: string; subject?: string },
): Promise<{
  directories: Array<string>;
  children: Array<Array<string>>;
  itemCount: number;
  state: string;
}> {
  SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
  const controller = new AbortController();

  const share = Sharing.share(files, { ...options, signal: controller.signal }).then(
    () => "fulfilled",
    (cause: unknown) => (cause instanceof FileSystemError ? cause.code : String(cause)),
  );

  let id = "";

  try {
    const held = await SharingTestHooks.awaitHold(10_000);
    expect(held.stage).toBe("before-presentation");
    id = held.batchId ?? "";
    const record = (await SharingTestHooks.listBatches()).find((batch) => batch.id === id);

    if (record === undefined) {
      throw new Error("expected the held batch to be recorded");
    }

    const { directories } = await batchEntries(record.uri);
    const children: Array<Array<string>> = [];

    for (const directory of directories) {
      children.push(await childNames(`${record.uri}${directory}/`));
    }

    controller.abort();
    expect(await share).toBe("cancelled");

    return { directories, children, itemCount: record.itemCount, state: record.state };
  } finally {
    SharingTestHooks.releaseHold();
    await waitUntil(
      async () =>
        id === "" || !(await SharingTestHooks.listBatches()).some((batch) => batch.id === id),
      5000,
    );
  }
}

describe("AS-17: subject and text add no staged attachment", () => {
  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-subject");
  let first: File;
  let second: File;

  beforeAll(async () => {
    first = root.createFile("report.txt");
    await first.writeText("first source\n");
    second = root.createFile("notes.txt");
    await second.writeText("second source\n");
  });

  afterEach(() => {
    SharingTestHooks.reset();
  });

  it("one file with a subject and text stages exactly one attachment", async () => {
    const layout = await stagedLayout(first, { subject: "AS-17 subject", text: "AS-17 body" });
    expect(layout.state).toBe("armed");
    expect(layout.itemCount).toBe(1);
    expect(layout.directories).toEqual(["0"]);
    expect(layout.children).toEqual([["report.txt"]]);
  });

  it("subject only: no body and no extra attachment are staged", async () => {
    const layout = await stagedLayout(first, { subject: "Subject only" });
    expect(layout.itemCount).toBe(1);
    expect(layout.directories).toEqual(["0"]);
    expect(layout.children).toEqual([["report.txt"]]);
  });

  it("two files with a subject stage two attachments, one file each, in request order", async () => {
    const layout = await stagedLayout([first, second], { subject: "Batch subject", text: "Body" });
    expect(layout.itemCount).toBe(2);
    expect(layout.directories).toEqual(["0", "1"]);
    expect(layout.children).toEqual([["report.txt"], ["notes.txt"]]);
  });

  it("an ordinary share with no text or subject stages the same layout afterwards", async () => {
    const layout = await stagedLayout(first, {});
    expect(layout.itemCount).toBe(1);
    expect(layout.directories).toEqual(["0"]);
    expect(layout.children).toEqual([["report.txt"]]);
    expect(await first.text()).toBe("first source\n");
    expect(await second.text()).toBe("second source\n");
  });
});
