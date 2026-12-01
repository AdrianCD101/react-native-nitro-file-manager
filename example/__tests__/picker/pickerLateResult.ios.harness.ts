import { afterEach, beforeEach, describe, expect, it, waitUntil } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { names, expectNothingPublished } from "./pickerHarnessSupport";
import { gateFree, tracked } from "./pickerHoldSupport";

describe("Picker results after view disappearance", () => {
  const root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-late-picker/`);
  const first = FileSystem.createFile(`${root.uri}first.txt`);
  const second = FileSystem.createFile(`${root.uri}second.txt`);
  const staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);
  const published = FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory);

  beforeEach(async () => {
    PickerTestHooks.reset();
    await root.remove({ idempotent: true });
    root.create();
    await first.writeText("first late selection\n");
    await second.writeText("second late selection\n");
  });

  afterEach(async () => {
    await PickerTestHooks.releasePresentation();
    PickerTestHooks.reset();
    await gateFree();
    await root.remove({ idempotent: true });
  });

  it("accepts a selection beyond the old dismissal grace without freeing a new reservation", async () => {
    PickerTestHooks.scriptNextPickerDisappearance([first.uri], 1000);
    const pick = tracked(Picker.pickFile({ mode: "open" }));
    await waitUntil(() => PickerTestHooks.presentationsStarted === 1, 5000);
    await gateFree();
    expect(pick.settlements).toBe(0);
    await PickerTestHooks.reservePresentation();

    try {
      const result = await pick.settled;
      expect(result.outcome).toBe("fulfilled");

      if (result.outcome !== "fulfilled") {
        throw result.error;
      }

      expect(result.value?.uri).toBe(first.uri);

      if (result.value === undefined) {
        throw new Error("Expected the late selected file");
      }

      expect(await result.value.text()).toBe("first late selection\n");
      expect(PickerTestHooks.latePickerCallbacks).toBe(1);
      expect(pick.settlements).toBe(1);
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
    } finally {
      // Even a failing regression drains the delayed delegate before resetting counters.
      await waitUntil(() => PickerTestHooks.latePickerCallbacks === 1, 5000);
      await PickerTestHooks.releasePresentation();
    }
  });

  it("keeps overlapping late selections attached to their original requests", async () => {
    PickerTestHooks.scriptNextPickerDisappearance([first.uri], 1000);
    const oldPick = tracked(Picker.pickFile({ mode: "open" }));
    await waitUntil(() => PickerTestHooks.presentationsStarted === 1, 5000);
    await gateFree();
    PickerTestHooks.scriptNextPickerDisappearance([second.uri], 2500);
    const newPick = tracked(Picker.pickFile({ mode: "open" }));

    try {
      const oldResult = await oldPick.settled;
      expect(oldResult.outcome).toBe("fulfilled");

      if (oldResult.outcome !== "fulfilled") {
        throw oldResult.error;
      }

      expect(oldResult.value?.uri).toBe(first.uri);
      expect(newPick.settlements).toBe(0);
      const newResult = await newPick.settled;
      expect(newResult.outcome).toBe("fulfilled");

      if (newResult.outcome !== "fulfilled") {
        throw newResult.error;
      }

      expect(newResult.value?.uri).toBe(second.uri);
      expect(PickerTestHooks.latePickerCallbacks).toBe(2);
      expect(oldPick.settlements).toBe(1);
      expect(newPick.settlements).toBe(1);
      await gateFree();
    } finally {
      await waitUntil(() => PickerTestHooks.latePickerCallbacks === 2, 5000);
      await Promise.all([oldPick.settled, newPick.settled]);
    }
  });

  it("keeps cancellation terminal when a late selection arrives", async () => {
    const stagingBefore = await names(staging);
    const publishedBefore = await names(published);
    const controller = new AbortController();
    PickerTestHooks.scriptNextPickerDisappearance([first.uri], 1000);
    const pick = tracked(Picker.pickFile({ mode: "copy", signal: controller.signal }));
    await waitUntil(() => PickerTestHooks.presentationsStarted === 1, 5000);
    await gateFree();
    controller.abort();
    const result = await pick.settled;
    expect(result.outcome).toBe("rejected");

    if (result.outcome !== "rejected") {
      throw new Error("Expected cancellation");
    }

    expect(result.error.code).toBe("cancelled");
    await PickerTestHooks.reservePresentation();

    try {
      await waitUntil(() => PickerTestHooks.latePickerCallbacks === 1, 5000);
      expect(pick.settlements).toBe(1);
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      expect(await names(staging)).toEqual(stagingBefore);
      await expectNothingPublished(published, publishedBefore);
      expect(await first.text()).toBe("first late selection\n");
    } finally {
      await PickerTestHooks.releasePresentation();
    }
  });

  it("settles disappearance without any delegate callback and leaves the UI slot reusable", async () => {
    PickerTestHooks.scriptNextPickerDisappearance([], 1000);
    const pick = tracked(Picker.pickFile({ mode: "open" }));
    await waitUntil(() => PickerTestHooks.presentationsStarted === 1, 5000);
    await gateFree();
    PickerTestHooks.scriptNextSelection([second.uri], false);
    const next = await Picker.pickFile({ mode: "open" });
    expect(next?.uri).toBe(second.uri);
    const result = await pick.settled;
    expect(result).toEqual({ outcome: "fulfilled", value: undefined });
    expect(pick.settlements).toBe(1);
    expect(PickerTestHooks.latePickerCallbacks).toBe(0);
    await gateFree();
  });
});
