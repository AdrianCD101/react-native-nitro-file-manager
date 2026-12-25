import { Platform } from "react-native";
import { describe, it, expect } from "react-native-harness";
import { File, FileSystem } from "react-native-nitro-file-manager";
import type { CaptureLocation } from "react-native-nitro-file-manager";

import { galleryFixtures } from "../../src/gallery/checks/galleryFixtures";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { BARE_PNG, ZONED_JPEG } from "./captureDateFixtures";
import {
  LATITUDE_ONLY_JPEG,
  NO_FIX_JPEG,
  NORTH_EAST_JPEG,
  NORTH_EAST_PNG,
  NORTH_WEST_HEIC,
  PAST_THE_POLE_JPEG,
  SOUTH_EAST_HEIC,
  SOUTH_WEST_JPEG,
} from "./captureLocationFixtures";

// EXIF stores degrees, minutes and seconds as fractions, so the decimals come back rounded.
function expectLocation(
  location: CaptureLocation | undefined,
  latitude: number,
  longitude: number,
): void {
  expect(location?.latitude).toBeCloseTo(latitude, 4);
  expect(location?.longitude).toBeCloseTo(longitude, 4);
}

describe("File.captureLocation", () => {
  const root = setupCacheRoot("harness-capture-location");

  async function fixture(name: string, base64: string): Promise<File> {
    const file = root.createFile(name);
    await file.writeBase64(base64);

    return file;
  }

  it("reads a JPEG taken in the north and east as positive degrees", async () => {
    const photo = await fixture("north-east.jpg", NORTH_EAST_JPEG);

    expectLocation(await photo.captureLocation(), 1.557, 110.344);
  });

  it("reads a JPEG taken in the south and west as negative degrees", async () => {
    const photo = await fixture("south-west.jpg", SOUTH_WEST_JPEG);

    expectLocation(await photo.captureLocation(), -33.4489, -70.6693);
  });

  it("signs a HEIC photo's latitude and longitude separately", async () => {
    const northWest = await fixture("north-west.heic", NORTH_WEST_HEIC);
    const southEast = await fixture("south-east.heic", SOUTH_EAST_HEIC);

    // AndroidX ExifInterface reads HEIC only from API 28 (ADR-0045).
    if (Platform.OS === "android" && Platform.Version < 28) {
      expect(await northWest.captureLocation()).toBeUndefined();
      expect(await southEast.captureLocation()).toBeUndefined();

      return;
    }

    expectLocation(await northWest.captureLocation(), 37.7749, -122.4194);
    expectLocation(await southEast.captureLocation(), -36.8485, 174.7633);
  });

  it("reads a PNG's location from its eXIf chunk", async () => {
    const image = await fixture("north-east.png", NORTH_EAST_PNG);

    expectLocation(await image.captureLocation(), 1.557, 110.344);
  });

  it("resolves undefined for a photo whose EXIF records no location", async () => {
    const photo = await fixture("dated.jpg", ZONED_JPEG);

    expect(await photo.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for an image without EXIF", async () => {
    const image = await fixture("bare.png", BARE_PNG);

    expect(await image.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for a photo with only one coordinate", async () => {
    const photo = await fixture("latitude-only.jpg", LATITUDE_ONLY_JPEG);

    expect(await photo.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for coordinates out of range", async () => {
    const photo = await fixture("past-the-pole.jpg", PAST_THE_POLE_JPEG);

    expect(await photo.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for the zeros a camera writes without a GPS fix", async () => {
    const photo = await fixture("no-fix.jpg", NO_FIX_JPEG);

    expect(await photo.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for a video", async () => {
    const video = await fixture("clip.mp4", galleryFixtures.video.base64);

    expect(await video.captureLocation()).toBeUndefined();
  });

  it("resolves undefined for a file that is not an image", async () => {
    const notes = root.createFile("notes.txt");
    await notes.writeText("1.557, 110.344");

    expect(await notes.captureLocation()).toBeUndefined();
  });

  it("rejects notFound for a missing file", async () => {
    const missing = FileSystem.file(`${root.uri}missing.jpg`);

    expect((await rejection(missing.captureLocation())).code).toBe("notFound");
  });

  it("reads a listed child", async () => {
    await fixture("listed.jpg", SOUTH_WEST_JPEG);
    const child = (await root.list()).find((entry) => entry.basename === "listed.jpg");

    if (!(child instanceof File)) {
      throw new Error("Expected the listed photo");
    }

    expectLocation(await child.captureLocation(), -33.4489, -70.6693);
  });
});
