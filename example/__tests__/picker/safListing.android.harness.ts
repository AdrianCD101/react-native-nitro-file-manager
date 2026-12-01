import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { byUri } from "../harnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const SCOPE = "root/listing";

function documentUri(path = ""): string {
  return `${TREE}/document/${encodeURIComponent(path ? `${SCOPE}/${path}` : SCOPE)}`;
}

/** These expectations use provider document IDs, never a name-based lookup as the oracle. */
describe("SAF listing snapshots and identities", () => {
  let backing: Directory;
  let fixtures: Directory;
  let directory: Directory;
  let probe: Directory;
  let events: File;
  let ownsBacking: boolean;

  beforeEach(async () => {
    PickerTestHooks.reset();
    backing = FileSystem.directory(`${FileSystem.cacheDirectory}harness-saf/`);
    ownsBacking = !backing.exists;

    if (ownsBacking) {
      backing.create();
    }

    fixtures = FileSystem.directory(`${backing.uri}listing/`);
    await fixtures.remove({ idempotent: true });
    fixtures.create();
    probe = FileSystem.directory(`${FileSystem.cacheDirectory}harness-listing-probe/`);
    await probe.remove({ idempotent: true });
    probe.create();
    events = probe.createFile("events.txt");
    directory = FileSystem.directory(documentUri());
  });

  afterEach(async () => {
    PickerTestHooks.reset();
    await probe.remove({ idempotent: true });
    await fixtures.remove({ idempotent: true });

    if (ownsBacking) {
      await backing.remove({ idempotent: true });
    }
  });

  async function observe(): Promise<void> {
    await events.writeText("");
    await FileSystem.file(`${probe.uri}scope.txt`).writeText(SCOPE);
  }

  async function recordedEvents(): Promise<Array<string>> {
    return (await events.text()).split("\n").filter((line) => line.length > 0);
  }

  it("passes explicit MIME hints to document creation before filename inference", async () => {
    await observe();
    const extensionless = directory.createFile("report", "application/pdf");
    const overridden = directory.createFile("report.txt", "application/pdf");
    expect(extensionless.exists).toBe(true);
    expect(extensionless.isDirectory).toBe(false);
    expect(overridden.exists).toBe(true);
    expect(extensionless.uri).toBe(documentUri("report"));
    await extensionless.writeText("%PDF-1.7\nfixture");
    expect(await FileSystem.file(`${fixtures.uri}report`).text()).toBe("%PDF-1.7\nfixture");
    // This provider infers returned metadata from names; its trace independently checks
    // the MIME argument received at creation, rather than inferring it from file.type.
    const calls = await recordedEvents();
    expect(calls).toContain(`create:application/pdf\t${SCOPE}/report`);
    expect(calls).toContain(`create:application/pdf\t${SCOPE}/report.txt`);
    expect(() => directory.createFile("report", "text/plain")).toThrow(/\balreadyExists:/);
    expect(await extensionless.text()).toBe("%PDF-1.7\nfixture");
  });

  it("keeps filename inference and generic fallback when the MIME hint is omitted", async () => {
    await observe();
    directory.createFile("inferred.pdf");
    directory.createFile("unknown");
    const calls = await recordedEvents();
    expect(calls).toContain(`create:application/pdf\t${SCOPE}/inferred.pdf`);
    expect(calls).toContain(`create:application/octet-stream\t${SCOPE}/unknown`);
    const local = fixtures.createFile("local.txt", "application/pdf");
    expect(local.type).toBe("text/plain");
  });

  it("rejects the directory MIME type before calling the provider to create a file", async () => {
    await observe();
    expect(() => directory.createFile("wrong-kind", "vnd.android.document/directory")).toThrow(
      /\binvalidArgument:/,
    );
    expect(FileSystem.file(`${fixtures.uri}wrong-kind`).exists).toBe(false);
    expect(await recordedEvents()).toEqual([]);
  });

  it("forwards MIME hints through picked, restored and listed directories", async () => {
    fixtures.createDirectory("sub");
    PickerTestHooks.scriptNextSelection([documentUri()], true);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("Expected a picked directory");
    }

    const token = await Picker.persist(picked);

    try {
      await observe();
      picked.createFile("picked-report", "application/pdf");
      const sub = (await picked.list()).find((entry) => entry.basename === "sub");

      if (sub === undefined || !sub.isDirectory) {
        throw new Error("Expected a listed directory");
      }

      const listed = sub.createFile("listed-report.txt", "application/pdf");
      expect(listed.exists).toBe(true);
      const restored = await Picker.restore(token);

      if (!restored.isDirectory) {
        throw new Error("Expected a restored directory");
      }

      restored.createFile("restored-report", "application/pdf");
      const calls = await recordedEvents();
      expect(calls).toContain(`create:application/pdf\t${SCOPE}/picked-report`);
      expect(calls).toContain(`create:application/pdf\t${SCOPE}/sub/listed-report.txt`);
      expect(calls).toContain(`create:application/pdf\t${SCOPE}/restored-report`);
    } finally {
      await Picker.forget(token);
    }
  });

  it("matches per-entry snapshots and keeps unknown metadata distinct from zero", async () => {
    await fixtures.createFile("empty.txt").writeText("");
    await fixtures.createFile("mime-png-not-an-image.txt").writeText("not a png");
    await fixtures.createFile("unknown-size.bin").writeText("unmeasured");
    await fixtures.createFile("unknown-metadata").writeText("unknown");
    fixtures.createDirectory("sub.txt").createFile("nested.txt");
    const rows = await directory.listInfo();
    const expected = (await directory.list()).map((entry) => entry.info());

    expect(rows.sort(byUri)).toEqual(expected.sort(byUri));
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.exists)).toBe(true);
    expect(rows.map((row) => row.basename).sort()).toEqual([
      "empty.txt",
      "mime-png-not-an-image.txt",
      "sub.txt",
      "unknown-metadata",
      "unknown-size.bin",
    ]);
    expect(rows.find((row) => row.uri === documentUri("empty.txt"))?.size).toBe(0);
    expect(rows.find((row) => row.uri === documentUri("unknown-size.bin"))?.size).toBeUndefined();
    expect(rows.find((row) => row.uri === documentUri("mime-png-not-an-image.txt"))?.type).toBe(
      "image/png",
    );
    expect(rows.find((row) => row.uri === documentUri("unknown-metadata"))).toMatchObject({
      size: undefined,
      modificationTime: undefined,
      type: undefined,
    });
    expect(rows.find((row) => row.isDirectory)).toMatchObject({
      uri: documentUri("sub.txt"),
      size: undefined,
      type: undefined,
    });
  });

  it("reads all listing metadata in one child query without child queries or payload opens", async () => {
    await fixtures.createFile("a.txt").writeText("abc");
    await fixtures
      .createFile("row-only-hidden.txt")
      .writeText("metadata is listable, content is not");
    fixtures.createDirectory("sub");
    await observe();
    const rows = await directory.listInfo();
    // Read the trace before any comparison calls can add provider work.
    expect(await recordedEvents()).toEqual([`metadata\t${SCOPE}`, `children\t${SCOPE}`]);
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.uri === documentUri("row-only-hidden.txt"))?.type).toBe(
      "text/plain",
    );
  });

  it("reuses MIME from the info cursor instead of querying the document again", async () => {
    await fixtures.createFile("mime-png-report.txt").writeText("abc");
    const file = FileSystem.file(documentUri("mime-png-report.txt"));
    await observe();
    expect(file.info()).toMatchObject({ size: 3, type: "image/png" });
    expect(await recordedEvents()).toEqual([`metadata\t${SCOPE}/mime-png-report.txt`]);
  });

  it("retains distinct document IDs for duplicate names in both listing paths", async () => {
    await fixtures.createDirectory("first").createFile("report.txt").writeText("first");
    await fixtures.createDirectory("second").createFile("report.txt").writeText("second report");
    const reports = (await directory.list()).filter((entry) => entry.basename === "report.txt");
    expect(reports.map((entry) => entry.uri).sort()).toEqual(
      [documentUri("alias-first"), documentUri("alias-second")].sort(),
    );

    for (const report of reports) {
      if (report.isDirectory) {
        throw new Error("Expected a file alias");
      }

      const expected = report.uri === documentUri("alias-first") ? "first" : "second report";
      expect(await report.text()).toBe(expected);
      expect(report.parentUri).toBe(directory.uri);
    }

    const rows = await directory.listInfo();

    for (const report of reports) {
      expect(rows.find((row) => row.uri === report.uri)).toEqual(report.info());
      // The provider's display name, not the alias document ID in the URI.
      expect(rows.find((row) => row.uri === report.uri)?.basename).toBe("report.txt");
    }

    // Totals traverse the exact listed entries too, including each alias once.
    expect(await directory.getSize()).toBe(2 * ("first".length + "second report".length));
    await FileSystem.file(`${fixtures.uri}first/report.txt`).remove();

    for (const report of reports) {
      if (report.isDirectory) {
        throw new Error("Expected a file alias");
      }

      if (report.uri === documentUri("alias-first")) {
        expect(report.exists).toBe(false);
        await expect(report.text()).rejects.toMatchObject({ code: "notFound" });
      } else {
        expect(await report.text()).toBe("second report");
      }
    }
  });

  it("can list through a picked directory and its access-lease wrapper", async () => {
    await fixtures.createFile("a.txt").writeText("picked");
    PickerTestHooks.scriptNextSelection([documentUri()], true);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("Expected a picked directory");
    }

    const token = await Picker.persist(picked);

    try {
      expect(await picked.listInfo()).toEqual([FileSystem.file(documentUri("a.txt")).info()]);
      await Picker.forget(token);
      expect((await picked.listInfo())[0]?.size).toBe(6);
    } finally {
      await Picker.forget(token);
    }
  });

  it("rejects denied, missing and wrong-kind directories while empty ones return no rows", async () => {
    expect(await directory.listInfo()).toEqual([]);
    fixtures.createDirectory("unlistable-sub");
    const denied = FileSystem.directory(documentUri("unlistable-sub"));
    await expect(denied.listInfo()).rejects.toMatchObject({ code: "permissionDenied" });
    await expect(FileSystem.directory(documentUri("missing")).listInfo()).rejects.toMatchObject({
      code: "notFound",
    });
    const replaced = FileSystem.directory(documentUri("replaced"));
    await fixtures.createFile("replaced").writeText("file");
    await expect(replaced.listInfo()).rejects.toMatchObject({ code: "notADirectory" });
  });
});
