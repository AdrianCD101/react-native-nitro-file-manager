import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { Picker } from "react-native-nitro-file-manager";
import type { Directory, File, FileSystemError } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import {
  discard,
  expectNothingPublished,
  importOne,
  names,
  setupBacking,
} from "./pickerHarnessSupport";

/**
 * ADR-0002: a pick or an export started while the app is not the foreground app rejects
 * `notForeground` at once, shows nothing, and is not shown later when the app returns.
 *
 * `SharingTestHooks.simulateBackground()` is the app's simulated background: every presenter
 * check, the picker's included, fails as it does with no foreground scene (iOS) or no resumed
 * host Activity (Android). A real Home press needs a device flow.
 *
 * Every unscripted call arms `declineNextPickerPresentation` first, so a call that gets past the
 * foreground check fails `ioError` where the chooser would be shown instead of showing it. An
 * abort cannot close a chooser Android has started, so no case may reach a real one.
 */
const NO_FOREGROUND_MESSAGE = "The app must be in the foreground; wait for AppState 'active'";

/** What a pick or an export resolves with. */
type PickerOutcome = File | Array<File> | Directory | undefined;

/** Rejects a call that reaches the chooser with `ioError` instead of showing it. */
async function declined(start: () => Promise<PickerOutcome>): Promise<FileSystemError> {
  PickerTestHooks.declineNextPickerPresentation();

  return rejection(start());
}

describe("ADR-0002: a pick or export while the app is not the foreground app", () => {
  const { backing, staging, published } = setupBacking();
  let source: File;

  beforeEach(async () => {
    SharingTestHooks.reset();
    source = backing.createFile("background.txt");
    await source.writeText("background source\n");
  });

  afterEach(async () => {
    await SharingTestHooks.simulateForeground();
    SharingTestHooks.reset();
    PickerTestHooks.reset();
  });

  it("every pick variant and export rejects notForeground, presents nothing and holds nothing", async () => {
    const importsBefore = await names(published);
    await SharingTestHooks.simulateBackground();

    const calls: Array<[string, () => Promise<PickerOutcome>]> = [
      ["pickFile", () => Picker.pickFile()],
      ["pickFile open", () => Picker.pickFile({ mode: "open" })],
      ["pickFiles", () => Picker.pickFiles()],
      ["pickDirectory", () => Picker.pickDirectory()],
      ["exportFile", () => Picker.exportFile(source)],
      // A name that differs from the source's makes iOS stage a renamed copy before presenting.
      ["exportFile renamed", () => Picker.exportFile(source, { suggestedName: "renamed.txt" })],
    ];

    for (const [label, call] of calls) {
      const error = await declined(call);
      expect(`${label}: ${error.code}`).toBe(`${label}: notForeground`);
      expect(error.message).toContain(NO_FOREGROUND_MESSAGE);
      // Each refusal releases what it took, so the next call is refused for the same reason.
      expect(await PickerTestHooks.hasPresentation()).toBe(false);
      expect(PickerTestHooks.presentationsStarted).toBe(0);
    }

    expect(PickerTestHooks.pickerPresentationDeclineArmed).toBe(true);
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, importsBefore);
    expect(await source.text()).toBe("background source\n");
  });

  it("after the app returns, nothing is shown and a fresh pick reaches the chooser", async () => {
    await SharingTestHooks.simulateBackground();
    expect((await declined(() => Picker.pickFile())).code).toBe("notForeground");
    await SharingTestHooks.simulateForeground();

    // The refused pick was not queued for the return.
    expect(PickerTestHooks.presentationsStarted).toBe(0);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);

    const error = await declined(() => Picker.pickFile());
    expect(error.code).toBe("ioError");
    expect(error.message).toContain("The system declined to present the picker");
    expect(PickerTestHooks.presentationsStarted).toBe(1);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);

    const picked = await importOne("background.txt");

    try {
      expect(await picked.text()).toBe("background source\n");
    } finally {
      await discard(picked);
    }
  });
});
