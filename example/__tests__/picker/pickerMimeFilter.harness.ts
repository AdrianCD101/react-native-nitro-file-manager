import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import {
  BACKING,
  IS_ANDROID,
  directories,
  discard,
  importOne,
  names,
  pngBytes,
  sourceUri,
  setupBacking,
  expectNothingPublished,
} from "./pickerHarnessSupport";

/**
 * M4, M5 and M7 (MIME filters and the imported-type snapshot) through a scripted
 * selection, so the chooser (which hides mismatches) is bypassed. The library
 * trusts the provider's metadata and never sniffs bytes. Android drives the
 * example's `HarnessDocumentsProvider` (`unknown-metadata`, `mime-png-`,
 * `mime-generic-`); iOS drives `file://` sources whose type comes from the
 * extension, so the equivalents are extensionless, `.bin` and `.txt` files.
 * The Android-only snapshot cases for provider metadata are in
 * pickerMimeFilter.android.harness.ts, and the iOS-only unrepresentable filter is in
 * picker.ios.harness.ts.
 */
const TEXT = "not an image\n";

/** Sources whose metadata is absent, unknown, generic or mismatching for an image filter. */
const REJECTED: Array<{ label: string; name: string }> = IS_ANDROID
  ? [
      { label: "absent metadata", name: "unknown-metadata" },
      { label: "unknown extension (octet-stream)", name: "blob.bin" },
      { label: "generic metadata on a .png name", name: "mime-generic-photo.png" },
      { label: "wildcard metadata (star slash star)", name: "mime-wildcard-photo.png" },
      { label: "mismatching text/plain", name: "plain.txt" },
    ]
  : [
      { label: "extensionless (no type)", name: "noext" },
      { label: "generic .bin (public.data)", name: "blob.bin" },
      { label: "mismatching text/plain", name: "plain.txt" },
    ];

/** A source that satisfies image/png on this platform. */
const VALID = "valid.png";

describe("Picker MIME filter (M4, M5)", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;

  beforeAll(() => {
    ({ backing, staging, published } = directories());
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile(VALID).writeBytes(pngBytes());

    for (const { name } of REJECTED) {
      await backing.createFile(name).writeText(TEXT);
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  /**
   * Nothing new is published and no staging is left. Every import first sweeps empty
   * folders, so an earlier suite's leftover in `before` may be gone; only additions count.
   */
  async function expectNoImport(before: Array<string>) {
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, before);
  }

  for (const filter of [["image/*"], ["image/png"]]) {
    for (const { label, name } of REJECTED) {
      it(`M4: ${label} rejects invalidArgument under ${filter.join(",")}`, async () => {
        const before = await names(published);
        PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
        const error = await rejection(Picker.pickFile({ types: filter }));
        expect(error.code).toBe("invalidArgument");
        await expectNoImport(before);
        expect(await FileSystem.file(`${BACKING}${name}`).text()).toBe(TEXT);
      });
    }
  }

  it("M4: the same rejection applies to pickFiles and to open mode", async () => {
    const before = await names(published);

    for (const { name } of REJECTED) {
      PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
      expect((await rejection(Picker.pickFiles({ types: ["image/*"] }))).code).toBe(
        "invalidArgument",
      );
      PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
      expect((await rejection(Picker.pickFile({ types: ["image/*"], mode: "open" }))).code).toBe(
        "invalidArgument",
      );
    }

    await expectNoImport(before);
  });

  it("M4: a filter that admits the type still imports the valid item", async () => {
    const before = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri(VALID)], false);
    const file = await Picker.pickFile({ types: ["image/png"] });

    if (file === undefined) {
      throw new Error("expected an imported file");
    }

    try {
      expect(file.type).toBe("image/png");
      expect(await names(published)).not.toEqual(before);
    } finally {
      await discard(file);
    }
  });

  // Android spells XML text/xml and Apple spells it application/xml. iOS accepts any spelling
  // Apple maps to the same specific type, so one filter list works on both platforms.
  for (const filter of [["text/xml"], ["application/xml", "text/xml"]]) {
    it(`M4: an XML spelling the platform maps to XML imports an .xml file under ${filter.join(",")}`, async () => {
      const name = "feed.xml";
      await backing.createFile(name).writeText("<feed/>\n");
      PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
      const file = await Picker.pickFile({ types: filter });

      if (file === undefined) {
        throw new Error("expected an imported file");
      }

      try {
        expect(file.basename).toBe(name);
      } finally {
        await discard(file);
      }
    });
  }

  for (const order of ["valid first", "mismatch first"]) {
    it(`M4: one mismatching item rejects the whole multi-pick (${order})`, async () => {
      const before = await names(published);
      const bad = sourceUri("plain.txt");
      const good = sourceUri(VALID);
      PickerTestHooks.scriptNextSelection(
        order === "valid first" ? [good, bad] : [bad, good],
        false,
      );
      const error = await rejection(Picker.pickFiles({ types: ["image/*"] }));
      expect(error.code).toBe("invalidArgument");
      await expectNoImport(before);
      expect(FileSystem.file(`${BACKING}${VALID}`).exists).toBe(true);
      expect(await FileSystem.file(`${BACKING}plain.txt`).text()).toBe(TEXT);
    });
  }

  it("M5: PNG bytes without matching metadata reject under a filter", async () => {
    const name = "png-bytes-no-metadata";
    await backing.createFile(name).writeBytes(pngBytes());
    const before = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    const error = await rejection(Picker.pickFile({ types: ["image/png"] }));
    expect(error.code).toBe("invalidArgument");
    await expectNoImport(before);
    expect(new Uint8Array(await FileSystem.file(`${BACKING}${name}`).bytes())[1]).toBe(0x50);
  });

  it("M5: PNG bytes under a .txt name reject an image filter and still import unfiltered", async () => {
    const name = "png-bytes-as-text.txt";
    await backing.createFile(name).writeBytes(pngBytes());
    const before = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    expect((await rejection(Picker.pickFile({ types: ["image/png"] }))).code).toBe(
      "invalidArgument",
    );
    await expectNoImport(before);

    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    const file = await Picker.pickFile();

    if (file === undefined) {
      throw new Error("expected an imported file");
    }

    try {
      expect(file.type).toBe("text/plain");
    } finally {
      await discard(file);
    }
  });

  it("M5: text bytes with image/png metadata are accepted (no sniffing)", async () => {
    // Android: the provider reports image/png for any `mime-png-` name.
    // iOS: the type comes from the `.png` extension.
    const name = IS_ANDROID ? "mime-png-text-bytes.txt" : "text-bytes.png";
    await backing.createFile(name).writeText(TEXT);
    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    const file = await Picker.pickFile({ types: ["image/png"] });

    if (file === undefined) {
      throw new Error("expected an imported file");
    }

    try {
      expect(file.type).toBe("image/png");
      expect(await file.text()).toBe(TEXT);
    } finally {
      await discard(file);
    }
  });
});

describe("Picker imported MIME snapshot (M7)", () => {
  const { backing } = setupBacking();

  it(
    IS_ANDROID
      ? "extensionless image/png import keeps image/png through reads and writes"
      : "import keeps the extension type through reads and writes",
    async () => {
      const name = IS_ANDROID ? "mime-png-extensionless" : "plain.txt";
      const expected = IS_ANDROID ? "image/png" : "text/plain";
      await backing.createFile(name).writeText("body");
      const file = await importOne(name);

      try {
        expect(file.type).toBe(expected);
        await file.writeText("rewritten");
        expect(await file.text()).toBe("rewritten");
        expect(file.type).toBe(expected);
        expect(file.info().type).toBe(expected);
      } finally {
        await discard(file);
      }
    },
  );

  it("move and rename clear the snapshot and infer from the new name", async () => {
    const name = IS_ANDROID ? "mime-png-snapshot.txt" : "snapshot.txt";
    await backing.createFile(name).writeText("snapshot");
    const file = await importOne(name);

    try {
      expect(file.type).toBe(IS_ANDROID ? "image/png" : "text/plain");
      await file.rename("renamed.txt");
      expect(file.type).toBe("text/plain");
      expect(file.info().type).toBe("text/plain");
      const moved = FileSystem.file(file.uri.replace(/[^/]+$/, "moved.png"));
      await file.move(moved);
      expect(file.type).toBe("image/png");
    } finally {
      await discard(file);
    }
  });

  it("a restored copy infers the same type as a freshly constructed file", async () => {
    const name = IS_ANDROID ? "mime-png-restore.txt" : "restore.png";
    await backing.createFile(name).writeText("restore");
    const file = await importOne(name);
    const token = await Picker.persist(file);

    try {
      const restored = await Picker.restore(token);

      if (restored.isDirectory) {
        throw new Error("expected a restored File");
      }

      const fresh = FileSystem.file(file.uri);
      expect(restored.type).toBe(fresh.type);
      expect(await restored.text()).toBe("restore");
    } finally {
      await Picker.forget(token);
      await discard(file);
    }
  });
});
