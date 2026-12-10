import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { GalleryTestHooks } from "react-native-nitro-file-manager/src/testing";

import { galleryFixtures } from "../../src/gallery/checks/galleryFixtures";
import { setupCacheRoot } from "../harnessSupport";

describe("Gallery PhotoKit readback", () => {
  // The harness cannot grant Photos read/write access itself, so without it the suite skips.
  // Deleting assets shows a system alert, so saved ones stay in Photos (32x32 blue).
  if (GalleryTestHooks.readAuthorization !== "authorized") {
    it.todo("needs read/write Photos authorization, granted before the run");

    return;
  }

  const root = setupCacheRoot("harness-gallery-photos");

  it("reports an unknown identifier as absent without rejecting", async () => {
    const inspection = await GalleryTestHooks.inspectAsset(
      "00000000-0000-0000-0000-000000000000/L0/001",
    );

    expect(inspection.found).toBe(false);
    expect(inspection.mediaKind).toBe("other");
    expect(inspection.decodable).toBe(false);
    expect(await GalleryTestHooks.deleteAssets([])).toBe(0);
  });

  it("finds a saved image as a decodable 32x32 image", async () => {
    const source = root.createFile(galleryFixtures.image.name);
    await source.writeBase64(galleryFixtures.image.base64);
    const inspection = await GalleryTestHooks.inspectAsset(await Gallery.save(source));
    expect(inspection).toMatchObject({
      found: true,
      mediaKind: "image",
      pixelWidth: 32,
      pixelHeight: 32,
      durationSeconds: 0,
      decodable: true,
    });
  });

  it("ignores android.album: the image saves into Photos as usual", async () => {
    const source = root.createFile("album-ignored.png");
    await source.writeBase64(galleryFixtures.image.base64);

    const inspection = await GalleryTestHooks.inspectAsset(
      await Gallery.save(source, { android: { album: "nfm-harness-album" } }),
    );

    expect(inspection).toMatchObject({ found: true, mediaKind: "image", decodable: true });
  });

  it("ios.album saves an image and a video into one Photos album, created on the first save", async () => {
    // A fresh title per run: Harness cannot answer the delete alert, so old albums stay.
    const album = `nfm-harness-album-${Date.now()}`;
    expect((await GalleryTestHooks.inspectAlbum("none", album)).albumsWithTitle).toBe(0);

    const image = root.createFile("album-image.png");
    await image.writeBase64(galleryFixtures.image.base64);
    const inAlbum = await Gallery.save(image, { ios: { album } });
    expect(await GalleryTestHooks.inspectAlbum(inAlbum, album)).toEqual({
      albumsWithTitle: 1,
      assetInFirstAlbum: true,
    });

    const video = root.createFile("album-video.mp4");
    await video.writeBase64(galleryFixtures.video.base64);
    const videoInAlbum = await Gallery.save(video, { ios: { album } });
    expect(await GalleryTestHooks.inspectAlbum(videoInAlbum, album)).toEqual({
      albumsWithTitle: 1,
      assetInFirstAlbum: true,
    });
    expect((await GalleryTestHooks.inspectAlbum(inAlbum, album)).assetInFirstAlbum).toBe(true);

    const plain = await Gallery.save(image);
    expect(await GalleryTestHooks.inspectAlbum(plain, album)).toEqual({
      albumsWithTitle: 1,
      assetInFirstAlbum: false,
    });
  });

  it("ios.album with undecodable bytes rejects ioError and creates no album", async () => {
    const album = `nfm-harness-corrupt-${Date.now()}`;
    const corrupt = root.createFile("album-corrupt.png");
    await corrupt.writeText("AG-9: image/png MIME with bytes that are not a PNG.");

    await expect(Gallery.save(corrupt, { ios: { album } })).rejects.toMatchObject({
      code: "ioError",
    });
    expect((await GalleryTestHooks.inspectAlbum("none", album)).albumsWithTitle).toBe(0);
  });

  it("concurrent saves with one ios.album make one album holding every image", async () => {
    const album = `nfm-harness-concurrent-${Date.now()}`;

    const sources = await Promise.all(
      ["concurrent-1.png", "concurrent-2.png", "concurrent-3.png"].map(async (name) => {
        const source = root.createFile(name);
        await source.writeBase64(galleryFixtures.image.base64);

        return source;
      }),
    );

    const identifiers = await Promise.all(
      sources.map((source) => Gallery.save(source, { ios: { album } })),
    );

    const inspections = await Promise.all(
      identifiers.map((identifier) => GalleryTestHooks.inspectAlbum(identifier, album)),
    );

    expect(inspections).toEqual(
      identifiers.map(() => ({ albumsWithTitle: 1, assetInFirstAlbum: true })),
    );
  });

  it("finds a saved video as a playable one-second 32x32 video", async () => {
    const source = root.createFile(galleryFixtures.video.name);
    await source.writeBase64(galleryFixtures.video.base64);
    const inspection = await GalleryTestHooks.inspectAsset(await Gallery.save(source));
    expect(inspection).toMatchObject({
      found: true,
      mediaKind: "video",
      pixelWidth: 32,
      pixelHeight: 32,
      decodable: true,
    });
    expect(Math.abs(inspection.durationSeconds - 1)).toBeLessThanOrEqual(0.25);
  });
});

type FixtureKind = keyof typeof galleryFixtures;

const FIXTURE_PIXELS = 32;

const FIXTURE_VIDEO_SECONDS = 1;

const DURATION_TOLERANCE = 0.25;

const CORRUPT_PNG_NAME = "ag8-corrupt.png";

const CORRUPT_PNG_TEXT = "AG-8: image/png MIME with bytes that are not a PNG.";

interface Settlement {
  identifier: string;
  outcome: string;
  settlements: number;
}

async function settle(request: Promise<string>): Promise<Settlement> {
  let settlements = 0;
  let outcome = "";
  let identifier = "";

  await request.then(
    (value) => {
      settlements += 1;
      outcome = "fulfilled";
      identifier = value;
    },
    (cause: unknown) => {
      settlements += 1;
      outcome = cause instanceof FileSystemError ? cause.code : String(cause);
    },
  );

  return { identifier, outcome, settlements };
}

// The seam returns metadata, not bytes, so a match is a decodable 32x32 render of the right kind.
async function expectCopyOfFixture(identifier: string, kind: FixtureKind): Promise<void> {
  const inspection = await GalleryTestHooks.inspectAsset(identifier);

  expect(inspection).toMatchObject({
    found: true,
    mediaKind: kind,
    pixelWidth: FIXTURE_PIXELS,
    pixelHeight: FIXTURE_PIXELS,
    decodable: true,
  });

  if (kind === "image") {
    expect(inspection.durationSeconds).toBe(0);
  } else {
    expect(Math.abs(inspection.durationSeconds - FIXTURE_VIDEO_SECONDS)).toBeLessThanOrEqual(
      DURATION_TOLERANCE,
    );
  }
}

async function writeFixture(directory: Directory, kind: FixtureKind): Promise<File> {
  const fixture = galleryFixtures[kind];
  const file = directory.createFile(fixture.name);
  await file.writeBase64(fixture.base64);
  expect(file.type).toBe(fixture.mime);
  expect(await file.base64()).toBe(fixture.base64);

  return file;
}

// Every verdict on a saved copy is read back from Photos by the identifier Gallery.save returned.
describe("Gallery iOS saves: AG-8, AG-3, AG-7 and AG-1", () => {
  // Skips without the grant, made before the run with settings-permissions photos and photos-add.
  if (GalleryTestHooks.readAuthorization !== "authorized") {
    it.todo("needs read/write Photos authorization, granted before the run");

    return;
  }

  const root = FileSystem.directory(`${FileSystem.cacheDirectory}harness-gallery-ios-saves/`);

  // AG-7's sandbox-local source lives under Documents, where the retired driver kept it.
  const documentsRoot = FileSystem.directory(
    `${FileSystem.documentDirectory}harness-gallery-ios-saves/`,
  );

  // The list proves every new identifier distinct from the earlier ones, repeat saves included.
  const saved: Array<string> = [];

  function track(settlement: Settlement): string {
    expect(settlement.outcome).toBe("fulfilled");
    expect(settlement.settlements).toBe(1);
    expect(settlement.identifier.length).toBeGreaterThan(0);
    expect(saved.includes(settlement.identifier)).toBe(false);
    saved.push(settlement.identifier);

    return settlement.identifier;
  }

  beforeAll(async () => {
    await root.remove({ idempotent: true });
    root.create();
    await documentsRoot.remove({ idempotent: true });
    documentsRoot.create();
  });

  afterAll(async () => {
    try {
      await root.remove({ idempotent: true });
    } finally {
      await documentsRoot.remove({ idempotent: true });
    }
  });

  it("AG-8: an image/png file whose bytes do not decode rejects ioError once and leaves the source unchanged", async () => {
    const directory = root.createDirectory("ag8");
    const corrupt = directory.createFile(CORRUPT_PNG_NAME);
    await corrupt.writeText(CORRUPT_PNG_TEXT);
    expect(corrupt.type).toBe(galleryFixtures.image.mime);

    // validate() passes the file on its MIME alone and the add-only grant is present, so the
    // rejection is Photos' own: its PHPhotosErrorDomain error maps to ioError.
    const result = await settle(Gallery.save(corrupt));

    expect(result.outcome).toBe("ioError");
    expect(result.settlements).toBe(1);
    expect(result.identifier).toBe("");
    expect(await corrupt.text()).toBe(CORRUPT_PNG_TEXT);
    // With no identifier the seam cannot look an asset up, so "nothing saved" is not asserted.
  });

  it("AG-8 recovery: right after the rejection a valid image saves with an identifier Photos finds, and the original is intact", async () => {
    const directory = root.createDirectory("ag8-recovery");
    const corrupt = directory.createFile(CORRUPT_PNG_NAME);
    await corrupt.writeText(CORRUPT_PNG_TEXT);
    expect((await settle(Gallery.save(corrupt))).outcome).toBe("ioError");

    const valid = await writeFixture(directory, "image");
    const identifier = track(await settle(Gallery.save(valid)));

    await expectCopyOfFixture(identifier, "image");
    expect(await valid.base64()).toBe(galleryFixtures.image.base64);
    expect(await corrupt.text()).toBe(CORRUPT_PNG_TEXT);
  });

  it("AG-3 recovery: with the add-only grant already present a save resolves once with an identifier and the original intact", async () => {
    // The precondition's settings-permissions call also grants add-only. A system prompt cannot be
    // seen here; it would stall this save instead.
    expect(GalleryTestHooks.readAuthorization).toBe("authorized");

    const directory = root.createDirectory("ag3");
    const source = await writeFixture(directory, "image");
    const identifier = track(await settle(Gallery.save(source)));

    await expectCopyOfFixture(identifier, "image");
    expect(await source.base64()).toBe(galleryFixtures.image.base64);
  });

  it("AG-7: a sandbox-local source under Documents saves once, reads back as the fixture and stays intact", async () => {
    const directory = documentsRoot.createDirectory("ag7");
    const source = await writeFixture(directory, "image");
    const identifier = track(await settle(Gallery.save(source)));

    await expectCopyOfFixture(identifier, "image");
    expect(source.exists).toBe(true);
    expect(await source.base64()).toBe(galleryFixtures.image.base64);
  });

  it("AG-1: image, video and image saves give three distinct identifiers that read back as their fixtures and outlive the source folder", async () => {
    const sources = root.createDirectory("ag1");

    const files = {
      image: await writeFixture(sources, "image"),
      video: await writeFixture(sources, "video"),
    };

    const copies: Array<{ identifier: string; kind: FixtureKind }> = [];

    for (const kind of ["image", "video", "image"] as const) {
      const identifier = track(await settle(Gallery.save(files[kind])));
      copies.push({ identifier, kind });

      // This save left the original and every copy made earlier in this test as they were.
      expect(await files[kind].base64()).toBe(galleryFixtures[kind].base64);

      for (const copy of copies) {
        await expectCopyOfFixture(copy.identifier, copy.kind);
      }
    }

    expect(copies.map((copy) => copy.kind)).toEqual(["image", "video", "image"]);
    expect(new Set(copies.map((copy) => copy.identifier)).size).toBe(3);

    await sources.remove();
    expect(sources.exists).toBe(false);
    expect(files.image.exists).toBe(false);
    expect(files.video.exists).toBe(false);

    for (const copy of copies) {
      await expectCopyOfFixture(copy.identifier, copy.kind);
    }
  });
});
