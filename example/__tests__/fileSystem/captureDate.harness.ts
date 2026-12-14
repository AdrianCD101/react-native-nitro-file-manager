import { Platform } from "react-native";
import { describe, it, expect } from "react-native-harness";
import { File, FileSystem } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  BARE_PNG,
  DATED_PNG,
  UNDATED_PNG,
  UNZONED_JPEG,
  ZONED_HEIC,
  ZONED_JPEG,
} from "./captureDateFixtures";

describe("File.captureDate", () => {
  const root = setupCacheRoot("harness-capture-date");

  async function fixture(name: string, base64: string): Promise<File> {
    const file = root.createFile(name);
    await file.writeBase64(base64);

    return file;
  }

  it("reads a JPEG's capture time with its offset and the instant they name", async () => {
    const photo = await fixture("zoned.jpg", ZONED_JPEG);

    expect(await photo.captureDate()).toEqual({
      local: "2026-10-18T12:05:00",
      offset: "+08:00",
      epochMs: 1_792_296_300_000,
    });
  });

  it("reads a JPEG's capture time without an offset as naming no instant", async () => {
    const photo = await fixture("unzoned.jpg", UNZONED_JPEG);

    expect(await photo.captureDate()).toEqual({
      local: "2026-10-18T12:05:00",
      offset: undefined,
      epochMs: undefined,
    });
  });

  it("reads a HEIC photo's capture time with its offset", async () => {
    const photo = await fixture("zoned.heic", ZONED_HEIC);

    // AndroidX ExifInterface reads HEIC only from API 28 (ADR-0045).
    if (Platform.OS === "android" && Platform.Version < 28) {
      expect(await photo.captureDate()).toBeUndefined();

      return;
    }

    expect(await photo.captureDate()).toEqual({
      local: "2025-03-09T23:59:58",
      offset: "-05:00",
      epochMs: 1_741_582_798_000,
    });
  });

  it("reads a PNG's capture time from its eXIf chunk", async () => {
    const image = await fixture("dated.png", DATED_PNG);

    expect(await image.captureDate()).toEqual({
      local: "2024-02-29T08:15:30",
      offset: "+05:45",
      epochMs: 1_709_173_830_000,
    });
  });

  it("resolves undefined for an image whose EXIF records no capture date", async () => {
    const image = await fixture("undated.png", UNDATED_PNG);

    expect(await image.captureDate()).toBeUndefined();
  });

  it("resolves undefined for an image without EXIF", async () => {
    const image = await fixture("bare.png", BARE_PNG);

    expect(await image.captureDate()).toBeUndefined();
  });

  it("resolves undefined for a file that is not an image", async () => {
    const notes = root.createFile("notes.txt");
    await notes.writeText("2026:10:18 12:05:00");

    expect(await notes.captureDate()).toBeUndefined();
  });

  it("rejects notFound for a missing file", async () => {
    const missing = FileSystem.file(`${root.uri}missing.jpg`);

    expect((await rejection(missing.captureDate())).code).toBe("notFound");
  });

  it("reads a listed child", async () => {
    await fixture("listed.jpg", ZONED_JPEG);
    const child = (await root.list()).find((entry) => entry.basename === "listed.jpg");

    if (!(child instanceof File)) {
      throw new Error("Expected the listed photo");
    }

    expect(await child.captureDate()).toMatchObject({
      local: "2026-10-18T12:05:00",
      offset: "+08:00",
    });
  });
});
