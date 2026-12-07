import { describe, it, expect, beforeEach } from "react-native-harness";
import { Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import {
  discard,
  expectCounters,
  expectNothingPublished,
  names,
  newlyPublished,
  pngBytes,
  setupBacking,
  sourceUri,
} from "./pickerHarnessSupport";
import { awaitHeldAt, HOLD_TIMEOUT, tracked } from "./pickerHoldSupport";

/**
 * Media library picks (ADR-0043) through `PickerTestHooks.scriptNextMediaSelection`, which stands
 * in for the photo picker without showing it. On iOS each fixture loads through an item provider,
 * as the photo picker's results do; on Android the example's documents provider serves them.
 * The real photo picker, HEIC and Live Photos are Argent and manual QA facts (AP-24).
 */
describe("Picker media picks", () => {
  const fixture = setupBacking();

  beforeEach(async () => {
    await fixture.backing.createFile("photo.png").writeBytes(pngBytes());
    await fixture.backing.createFile("second.png").writeBytes(pngBytes());
    await fixture.backing.createFile("clip.mp4").writeText("not really a movie\n");
    await fixture.backing.createFile("notes.txt").writeText("not media\n");
  });

  it("imports a photo and a video as owned copies, calling onImportStart once with the count", async () => {
    const before = await names(fixture.published);
    const starts: Array<number> = [];
    PickerTestHooks.scriptNextMediaSelection([sourceUri("photo.png"), sourceUri("clip.mp4")]);

    const files = await Picker.pickMediaFiles({ onImportStart: (count) => starts.push(count) });

    try {
      expect(files.map((file) => file.basename).sort()).toEqual(["clip.mp4", "photo.png"]);

      for (const file of files) {
        expect(file.uri.startsWith(fixture.published.uri)).toBe(true);
      }

      const clip = files.find((file) => file.basename === "clip.mp4");
      expect(await clip?.text()).toBe("not really a movie\n");
      expect(starts).toEqual([2]);
      expect(await names(fixture.staging)).toEqual([]);
      expect(await newlyPublished(fixture.published, before)).toHaveLength(1);
      expectCounters(1, 1);
    } finally {
      if (files[0] !== undefined) {
        await discard(files[0]);
      }
    }
  });

  it("imports a single photo with its MIME type", async () => {
    PickerTestHooks.scriptNextMediaSelection([sourceUri("photo.png")]);
    const photo = await Picker.pickMediaFile({ kinds: ["image"] });

    if (photo === undefined) {
      throw new Error("expected an imported photo");
    }

    try {
      expect(photo.basename).toBe("photo.png");
      expect(photo.type).toBe("image/png");
      expect(photo.size).toBe(pngBytes().byteLength);
    } finally {
      await discard(photo);
    }
  });

  it("resolves a dismissal empty and never calls onImportStart", async () => {
    const starts: Array<number> = [];
    PickerTestHooks.scriptNextMediaSelection([]);
    expect(await Picker.pickMediaFiles({ onImportStart: (count) => starts.push(count) })).toEqual(
      [],
    );
    PickerTestHooks.scriptNextMediaSelection([]);
    expect(await Picker.pickMediaFile({ onImportStart: (count) => starts.push(count) })).toBe(
      undefined,
    );
    expect(starts).toEqual([]);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
  });

  it("imports at most limit items when the picker hands over more", async () => {
    const starts: Array<number> = [];

    PickerTestHooks.scriptNextMediaSelection([
      sourceUri("photo.png"),
      sourceUri("second.png"),
      sourceUri("clip.mp4"),
    ]);

    const files = await Picker.pickMediaFiles({
      limit: 2,
      onImportStart: (count) => starts.push(count),
    });

    try {
      expect(files).toHaveLength(2);
      expect(starts).toEqual([2]);
      expect(PickerTestHooks.importSinksOpened).toBe(2);
    } finally {
      if (files[0] !== undefined) {
        await discard(files[0]);
      }
    }
  });

  it("rejects an item of a kind that was not requested before copying anything", async () => {
    const before = await names(fixture.published);
    const starts: Array<number> = [];
    PickerTestHooks.scriptNextMediaSelection([sourceUri("clip.mp4"), sourceUri("photo.png")]);

    const error = await rejection(
      Picker.pickMediaFiles({ kinds: ["video"], onImportStart: (count) => starts.push(count) }),
    );

    expect(error.code).toBe("invalidArgument");
    expect(starts).toEqual([]);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    await expectNothingPublished(fixture.published, before);
  });

  it("fails the whole pick when one item cannot be copied, and publishes nothing", async () => {
    const before = await names(fixture.published);
    PickerTestHooks.scriptNextMediaSelection([sourceUri("photo.png"), sourceUri("clip.mp4")]);
    PickerTestHooks.failImportWrite(2);

    const error = await rejection(Picker.pickMediaFiles());
    expect(error.code).toBe("ioError");
    expect(PickerTestHooks.importSinksOpened).toBe(2);
    // Cleanup finished before the error was reported (ADR-0021).
    expect(await names(fixture.staging)).toEqual([]);
    await expectNothingPublished(fixture.published, before);
  });

  it("an abort after onImportStart rejects cancelled once the partial import is removed", async () => {
    const before = await names(fixture.published);
    const starts: Array<number> = [];
    PickerTestHooks.scriptNextMediaSelection([sourceUri("photo.png"), sourceUri("clip.mp4")]);
    PickerTestHooks.holdNextPick("beforeCopy", HOLD_TIMEOUT);
    const controller = new AbortController();

    const pick = tracked(
      Picker.pickMediaFiles({
        signal: controller.signal,
        onImportStart: (count) => starts.push(count),
      }),
    );

    await awaitHeldAt("beforeCopy");
    expect(starts).toEqual([2]);
    // The request owns a staging area while it is parked.
    expect((await names(fixture.staging)).length).toBe(1);

    controller.abort();
    const aborted = await pick.settled;
    expect(aborted.outcome).toBe("rejected");

    if (aborted.outcome === "rejected") {
      expect(aborted.error.code).toBe("cancelled");
    }

    // Cleanup finished before the cancellation was reported (ADR-0021).
    expect(await names(fixture.staging)).toEqual([]);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    await expectNothingPublished(fixture.published, before);
    expect(pick.settlements).toBe(1);
  });

  it("rejects busy while another presentation holds the gate, without showing the picker", async () => {
    await PickerTestHooks.reservePresentation();

    try {
      expect((await rejection(Picker.pickMediaFile())).code).toBe("busy");
      expectCounters(1, 0);
    } finally {
      await PickerTestHooks.releasePresentation();
    }
  });

  it("leaves a scripted document selection for the next document pick", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("notes.txt")], false);
    PickerTestHooks.scriptNextMediaSelection([sourceUri("photo.png")]);

    const photo = await Picker.pickMediaFile();
    const notes = await Picker.pickFile();

    try {
      expect(photo?.basename).toBe("photo.png");
      expect(notes?.basename).toBe("notes.txt");
    } finally {
      for (const copy of [photo, notes]) {
        if (copy !== undefined) {
          await discard(copy);
        }
      }
    }
  });
});
