import { describe, it, expect } from "react-native-harness";

import { discard, importOne, setupBacking } from "./pickerHarnessSupport";

/**
 * M4 and M7 on Android: the imported-type snapshot keeps generic, wildcard and absent
 * provider metadata as reported by the example's `HarnessDocumentsProvider`
 * (`mime-generic-`, `mime-wildcard-`, `unknown-metadata`) and never infers an image type
 * from a `.png` name. iOS takes the type from the extension, so it has no such metadata.
 * The shared cases are in pickerMimeFilter.harness.ts.
 */
describe("Picker imported MIME snapshot (M7)", () => {
  const { backing } = setupBacking();

  it("generic provider metadata on a .png name keeps the generic snapshot, not image/png", async () => {
    await backing.createFile("mime-generic-photo.png").writeText("generic");
    const file = await importOne("mime-generic-photo.png");

    try {
      expect(file.type).not.toBe("image/png");
      expect(file.type).toBe("application/octet-stream");
      expect(file.info().type).toBe("application/octet-stream");
    } finally {
      await discard(file);
    }
  });

  it("M4: wildcard provider metadata imports unfiltered and is not inferred as image/png", async () => {
    await backing.createFile("mime-wildcard-photo.png").writeText("wildcard");
    const file = await importOne("mime-wildcard-photo.png");

    try {
      expect(file.type).not.toBe("image/png");
      // Observation, not contract: the copy's snapshot is the raw wildcard string. Unfiltered
      // acceptance and the absence of an inferred image type are what M3/M4 require.
      expect(await file.text()).toBe("wildcard");
    } finally {
      await discard(file);
    }
  });

  it("null provider metadata does not become an inferred image type", async () => {
    await backing.createFile("unknown-metadata").writeText("unknown");
    const file = await importOne("unknown-metadata");

    try {
      expect(file.type === undefined || file.type === "application/octet-stream").toBe(true);
    } finally {
      await discard(file);
    }
  });
});
