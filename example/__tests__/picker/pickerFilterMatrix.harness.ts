import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import {
  BACKING,
  directories,
  discard,
  names,
  pngBytes,
  sourceUri,
  expectNothingPublished,
} from "./pickerHarnessSupport";

/**
 * AP-8 (M2, M3): the accepting side of the `types` filter, as a table. Filters
 * omitted, empty, exact and wildcard (and an exact list) x single and multi selection
 * x copy and open mode, all through a scripted selection. The rejecting side (M4, M5)
 * lives in `pickerMimeFilter.harness.ts` and is not repeated. Every cell checks the
 * result type, bytes, order, where the result lives (published copy or the original)
 * and that the source is intact. Android drives the example's `HarnessDocumentsProvider`;
 * iOS drives `file://` sources typed by extension. Source ASCII only.
 */
type Filter = { label: string; options: { types?: Array<string> }; sources: Array<string> };

const MIXED = ["valid.png", "note.txt", "other.png"];

const IMAGES = ["valid.png", "other.png"];

const TEXT_ONLY = ["note.txt"];

/** Omitted and empty admit anything, so their selections mix types. Filters admit only matches. */
const FILTERS: Array<Filter> = [
  { label: "omitted", options: {}, sources: MIXED },
  { label: "empty array", options: { types: [] }, sources: MIXED },
  { label: "exact image/png", options: { types: ["image/png"] }, sources: IMAGES },
  { label: "wildcard image/*", options: { types: ["image/*"] }, sources: IMAGES },
  { label: "wildcard text/*", options: { types: ["text/*"] }, sources: TEXT_ONLY },
  {
    label: "exact list text/plain + image/png",
    options: { types: ["text/plain", "image/png"] },
    sources: MIXED,
  },
];

const NOTE_BODY = "matrix text body\n";

function mimeOf(name: string): string {
  return name.endsWith(".png") ? "image/png" : "text/plain";
}

async function readBack(name: string): Promise<ArrayBuffer> {
  return FileSystem.createFile(`${BACKING}${name}`).bytes();
}

function expectedBytes(name: string): Uint8Array {
  return name.endsWith(".png") ? new Uint8Array(pngBytes()) : new TextEncoder().encode(NOTE_BODY);
}

async function expectSourcesIntact(sources: Array<string>) {
  for (const name of sources) {
    expect(new Uint8Array(await readBack(name))).toEqual(expectedBytes(name));
  }
}

async function expectResult(file: File, name: string, mode: "copy" | "open") {
  const inImports =
    file.uri.startsWith(PickerTestHooks.importPublishedDirectory) ||
    file.uri.startsWith(PickerTestHooks.importStagingDirectory);

  expect(inImports).toBe(mode === "copy");
  expect(file.basename).toBe(name);
  expect(file.type).toBe(mimeOf(name));
  expect(new Uint8Array(await file.bytes())).toEqual(expectedBytes(name));
}

describe("Picker filter matrix (M2, M3)", () => {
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
    await backing.createFile("valid.png").writeBytes(pngBytes());
    await backing.createFile("other.png").writeBytes(pngBytes());
    await backing.createFile("note.txt").writeText(NOTE_BODY);
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  for (const mode of ["copy", "open"] as const) {
    for (const filter of FILTERS) {
      const options = mode === "open" ? { ...filter.options, mode } : filter.options;

      it(`single ${mode}: ${filter.label} admits a matching file`, async () => {
        const name = filter.sources[0] ?? "";
        const before = await names(published);
        PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
        const file = await Picker.pickFile(options);

        if (file === undefined) {
          throw new Error("expected a picked file");
        }

        try {
          await expectResult(file, name, mode);
          expect(file.isDirectory).toBe(false);

          if (mode === "copy") {
            expect(await names(published)).not.toEqual(before);
          } else {
            await expectNothingPublished(published, before);
          }

          expect(await names(staging)).toEqual([]);
          await expectSourcesIntact(filter.sources);
        } finally {
          if (mode === "copy") {
            await discard(file);
          }
        }
      });

      it(`multi ${mode}: ${filter.label} admits every selected file in order`, async () => {
        const before = await names(published);
        const order = [...filter.sources].reverse();
        PickerTestHooks.scriptNextSelection(
          order.map((name) => sourceUri(name)),
          false,
        );
        const files = await Picker.pickFiles(options);

        try {
          expect(files.map((file) => file.basename)).toEqual(order);

          for (const [index, file] of files.entries()) {
            await expectResult(file, order[index] ?? "", mode);
          }

          if (mode === "copy") {
            expect(new Set(files.map((file) => file.uri)).size).toBe(order.length);
            expect(await names(published)).not.toEqual(before);
          } else {
            await expectNothingPublished(published, before);
          }

          expect(await names(staging)).toEqual([]);
          await expectSourcesIntact(filter.sources);
        } finally {
          if (mode === "copy") {
            for (const file of files) {
              await discard(file);
            }
          }
        }
      });
    }
  }

  it("omitted and empty filters admit a type no filter row names (any file is allowed)", async () => {
    await backing.createFile("data.json").writeText("{}");

    const optionSets: Array<{ types?: Array<string> }> = [{}, { types: [] }];

    for (const options of optionSets) {
      PickerTestHooks.scriptNextSelection([sourceUri("data.json")], false);
      const file = await Picker.pickFile(options);

      if (file === undefined) {
        throw new Error("expected a picked file");
      }

      try {
        expect(file.basename).toBe("data.json");
        expect(await file.text()).toBe("{}");
      } finally {
        await discard(file);
      }
    }
  });

  it("a dismissed (empty) multi selection under each filter resolves to an empty array in both modes", async () => {
    const before = await names(published);

    for (const filter of FILTERS) {
      for (const mode of ["copy", "open"] as const) {
        PickerTestHooks.scriptNextSelection([], false);
        expect(await Picker.pickFiles({ ...filter.options, mode })).toEqual([]);
      }
    }

    await expectNothingPublished(published, before);
  });
});
