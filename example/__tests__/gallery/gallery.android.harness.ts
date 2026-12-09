import { Platform } from "react-native";
import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, Gallery } from "react-native-nitro-file-manager";

import { GalleryTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { galleryFixtures } from "../../src/gallery/checks/galleryFixtures";

// example/android/app/src/main/java/com/nitrofilemanagerexample/HarnessContentProvider.kt serves
// `cacheDir/harness-content/` as single documents; a `failstream-` name streams a 16-byte prefix
// through a reliable pipe and then closes it with an error (AG-6). Test sources stay ASCII only.
const CONTENT_AUTHORITY = "content://com.nitrofilemanagerexample.harness/";

const FAIL_STREAM_NAME = "failstream-ag6-gallery-source.png";

// `pipe-` names serve their bytes through a pipe and report no size: the save must not
// need to stat or seek the source.
const PIPE_IMAGE_NAME = "pipe-q13-gallery-image.png";

const PIPE_VIDEO_NAME = "pipe-q13-gallery-video.mp4";

const PIPE_CORRUPT_NAME = "pipe-q13-gallery-corrupt.png";

// example/android/app/src/main/assets/gallery-asset-fixture.png is packaged by the example APK
// (not served by Metro) and is byte-identical to `galleryFixtures.image`, so that constant is
// the expected value for the asset leg too (AG-7).
const ASSET_URI = "asset:///gallery-asset-fixture.png";

describe("Gallery MediaStore copies", () => {
  const root = FileSystem.directory(`${FileSystem.cacheDirectory}harness-gallery-media/`);
  const backing = FileSystem.directory(`${FileSystem.cacheDirectory}harness-content/`);
  const saved = new Set<string>();

  beforeAll(async () => {
    await root.remove({ idempotent: true });
    root.create();
  });

  afterAll(async () => {
    try {
      for (const uri of saved) {
        await FileSystem.file(uri).remove({ idempotent: true });
      }
    } finally {
      // Only this suite's own documents leave the shared `harness-content/`; the folder may stay.
      for (const name of [FAIL_STREAM_NAME, PIPE_IMAGE_NAME, PIPE_VIDEO_NAME, PIPE_CORRUPT_NAME]) {
        await FileSystem.file(`${backing.uri}${name}`).remove({ idempotent: true });
      }

      await root.remove({ idempotent: true });
    }
  });

  for (const [kind, fixture] of Object.entries(galleryFixtures)) {
    if (Number(Platform.Version) < 29) {
      it(`refuses ${kind} saving below API 29`, async () => {
        const source = root.createFile(fixture.name);
        await source.writeBase64(fixture.base64);
        await expect(Gallery.save(source)).rejects.toMatchObject({ code: "unsupported" });
        expect(await source.base64()).toBe(fixture.base64);
      });
      continue;
    }

    it(`copies ${kind} bytes, creates independent assets and preserves the original`, async () => {
      const source = root.createFile(fixture.name);
      await source.writeBase64(fixture.base64);
      const hash = await source.hash("sha256");
      const first = await Gallery.save(source);
      saved.add(first);
      expect(first.startsWith("content://media/")).toBe(true);
      const copy = FileSystem.file(first);
      expect(await copy.hash("sha256")).toBe(hash);
      expect(copy.type).toBe(fixture.mime);
      expect(await source.hash("sha256")).toBe(hash);

      // Saving a returned content source also exercises the content:// backend.
      const second = await Gallery.save(copy);
      saved.add(second);
      expect(second).not.toBe(first);
      await source.remove();
      expect(await copy.hash("sha256")).toBe(hash);
      expect(await FileSystem.file(second).hash("sha256")).toBe(hash);
    });
  }

  if (Number(Platform.Version) >= 29) {
    it("android.album saves images and videos into one Pictures/<album>/ folder; no album keeps the defaults", async () => {
      const album = "nfm-harness-album";

      const cases = [
        { fixture: galleryFixtures.image, defaultPath: "Pictures/" },
        { fixture: galleryFixtures.video, defaultPath: "Movies/" },
      ];

      for (const { fixture, defaultPath } of cases) {
        const source = root.createFile(fixture.name);
        await source.writeBase64(fixture.base64);

        const inAlbum = await Gallery.save(source, { android: { album } });
        saved.add(inAlbum);

        expect(await GalleryTestHooks.inspectAsset(inAlbum)).toMatchObject({
          found: true,
          decodable: true,
          relativePath: `Pictures/${album}/`,
        });
        expect(await FileSystem.file(inAlbum).base64()).toBe(fixture.base64);

        const plain = await Gallery.save(source);
        saved.add(plain);
        expect((await GalleryTestHooks.inspectAsset(plain)).relativePath).toBe(defaultPath);
        await source.remove();
      }
    });

    it("AG-8: rejects undecodable image and video bytes as ioError and publishes nothing", async () => {
      const corrupt = [
        { name: "ag8-corrupt.png", mime: "image/png" },
        { name: "ag8-corrupt.mp4", mime: "video/mp4" },
      ];

      for (const fixture of corrupt) {
        const source = root.createFile(fixture.name);
        await source.writeText(`AG-8: ${fixture.mime} MIME with bytes that are not media.`);
        const hash = await source.hash("sha256");
        expect(source.type).toBe(fixture.mime);
        await expect(Gallery.save(source)).rejects.toMatchObject({ code: "ioError" });
        expect(await source.hash("sha256")).toBe(hash);
      }

      // A truncated container fails the header decode too: half of the real PNG.
      const truncated = root.createFile("ag8-truncated.png");
      const halfLength = Math.floor(galleryFixtures.image.base64.length / 8) * 4;
      await truncated.writeBase64(galleryFixtures.image.base64.slice(0, halfLength));
      await expect(Gallery.save(truncated)).rejects.toMatchObject({ code: "ioError" });

      // Recovery: real media still saves after the refusals.
      const valid = root.createFile(galleryFixtures.video.name);
      await valid.writeBase64(galleryFixtures.video.base64);
      const recovered = await Gallery.save(valid);
      saved.add(recovered);
      expect(recovered.startsWith("content://media/")).toBe(true);
    });

    it("AG-6: a reveal failure leaves no published or pending row, and a retry succeeds", async () => {
      const source = root.createFile(galleryFixtures.image.name);
      await source.writeBase64(galleryFixtures.image.base64);
      const hash = await source.hash("sha256");

      PickerTestHooks.failGalleryReveal();
      expect(PickerTestHooks.galleryRevealFailureArmed).toBe(true);

      await expect(Gallery.save(source)).rejects.toMatchObject({ code: "ioError" });

      // One-shot: the arm is consumed even though the reveal failed, and the original is
      // untouched. `MediaStoreInsert`'s shared failure path deleted the pending row; there is
      // no JS API to assert its absence directly, so the Argent QA flow
      // confirms zero rows externally via `adb shell content query`.
      expect(PickerTestHooks.galleryRevealFailureArmed).toBe(false);
      expect(await source.hash("sha256")).toBe(hash);

      const retry = await Gallery.save(source);
      saved.add(retry);
      expect(await FileSystem.file(retry).hash("sha256")).toBe(hash);
    });

    it("AG-6: a stream that fails after a partial prefix rejects ioError, keeps the source, and a retry saves", async () => {
      if (!backing.exists) {
        backing.create();
      }

      const document = backing.createFile(FAIL_STREAM_NAME);
      await document.writeBase64(galleryFixtures.image.base64);
      const streamed = FileSystem.file(`${CONTENT_AUTHORITY}${FAIL_STREAM_NAME}`);

      try {
        // The MIME gate passes: the failure is the stream, not the type.
        expect(streamed.exists).toBe(true);
        expect(streamed.type).toBe(galleryFixtures.image.mime);

        await expect(Gallery.save(streamed)).rejects.toMatchObject({ code: "ioError" });

        // The stream dies inside the copy loop, which takes `MediaStoreInsert`'s shared failure
        // path and deletes the pending row (pipe-served sources are copied, not refused). There is no JS API to assert the absence of a
        // row directly; the retired `qa-gallery-failed-copy-android` flow
        // confirmed zero rows externally via `adb shell content query`.
        expect(streamed.exists).toBe(true);
        expect(await document.base64()).toBe(galleryFixtures.image.base64);

        const valid = root.createFile("ag6-failstream-retry.png");
        await valid.writeBase64(galleryFixtures.image.base64);
        const retry = await Gallery.save(valid);
        saved.add(retry);
        expect(retry.startsWith("content://media/")).toBe(true);
        expect(await FileSystem.file(retry).base64()).toBe(galleryFixtures.image.base64);
        expect(await GalleryTestHooks.inspectAsset(retry)).toMatchObject({
          found: true,
          mediaKind: "image",
          decodable: true,
        });
      } finally {
        await document.remove({ idempotent: true });
      }
    });

    it("saves pipe-backed content:// image and video sources with exact bytes", async () => {
      if (!backing.exists) {
        backing.create();
      }

      const cases = [
        { kind: "image", name: PIPE_IMAGE_NAME, fixture: galleryFixtures.image },
        { kind: "video", name: PIPE_VIDEO_NAME, fixture: galleryFixtures.video },
      ] as const;

      const documents = cases.map(({ name }) => backing.createFile(name));

      try {
        for (const [index, { kind, name, fixture }] of cases.entries()) {
          const document = documents[index];
          await document.writeBase64(fixture.base64);
          const streamed = FileSystem.file(`${CONTENT_AUTHORITY}${name}`);

          // A pipe-served document has a type but no size and cannot be seeked.
          expect(streamed.exists).toBe(true);
          expect(streamed.type).toBe(fixture.mime);
          expect(streamed.size).toBeUndefined();

          const identifier = await Gallery.save(streamed);
          saved.add(identifier);
          expect(identifier.startsWith("content://media/")).toBe(true);
          const copy = FileSystem.file(identifier);
          expect(copy.type).toBe(fixture.mime);
          expect(await copy.base64()).toBe(fixture.base64);
          expect(await GalleryTestHooks.inspectAsset(identifier)).toMatchObject({
            found: true,
            mediaKind: kind,
            decodable: true,
          });

          // The provider's backing document is untouched and still served after the save.
          expect(await document.base64()).toBe(fixture.base64);
          expect(streamed.exists).toBe(true);
        }
      } finally {
        for (const document of documents) {
          await document.remove({ idempotent: true });
        }
      }
    });

    it("a corrupt pipe-backed image rejects ioError, keeps the source, and a retry saves", async () => {
      if (!backing.exists) {
        backing.create();
      }

      const document = backing.createFile(PIPE_CORRUPT_NAME);
      const corruptText = "not a png at all, served through a pipe";
      await document.writeText(corruptText);
      const streamed = FileSystem.file(`${CONTENT_AUTHORITY}${PIPE_CORRUPT_NAME}`);

      try {
        expect(streamed.type).toBe(galleryFixtures.image.mime);
        expect(streamed.size).toBeUndefined();

        // The bytes arrive through the pipe and fail the decode on the pending row, which is
        // deleted on the shared failure path. Row absence is not observable from JS (see AG-6).
        await expect(Gallery.save(streamed)).rejects.toMatchObject({ code: "ioError" });
        expect(await document.text()).toBe(corruptText);
        expect(streamed.exists).toBe(true);

        const valid = root.createFile("q13-pipe-retry.png");
        await valid.writeBase64(galleryFixtures.image.base64);
        const retry = await Gallery.save(valid);
        saved.add(retry);
        expect(await FileSystem.file(retry).base64()).toBe(galleryFixtures.image.base64);
      } finally {
        await document.remove({ idempotent: true });
      }
    });

    it("AG-7: saves a FileProvider content:// view of an owned PNG, keeping the copy independent", async () => {
      const source = root.createFile("ag7-content-source.png");
      await source.writeBase64(galleryFixtures.image.base64);
      const contentUri = source.contentUri();
      expect(contentUri.startsWith("content://")).toBe(true);
      expect(contentUri).toContain(".nitrofilemanager.fileprovider/");
      const provided = FileSystem.file(contentUri);
      expect(provided.type).toBe(galleryFixtures.image.mime);

      const identifier = await Gallery.save(provided);
      saved.add(identifier);
      expect(identifier.startsWith("content://media/")).toBe(true);
      const copy = FileSystem.file(identifier);
      expect(copy.type).toBe(galleryFixtures.image.mime);
      expect(await copy.base64()).toBe(galleryFixtures.image.base64);
      expect(await GalleryTestHooks.inspectAsset(identifier)).toMatchObject({
        found: true,
        mediaKind: "image",
        decodable: true,
      });

      // The source still resolves through both views with its bytes unchanged.
      expect(FileSystem.file(contentUri).exists).toBe(true);
      expect(await provided.base64()).toBe(galleryFixtures.image.base64);
      expect(await source.base64()).toBe(galleryFixtures.image.base64);

      // The saved copy outlives the source.
      await source.remove();
      expect(await copy.base64()).toBe(galleryFixtures.image.base64);
      expect((await GalleryTestHooks.inspectAsset(identifier)).found).toBe(true);
    });

    it("AG-7: saves the bundled asset:// PNG and leaves the read-only asset readable", async () => {
      const asset = FileSystem.file(`${FileSystem.bundleDirectory}gallery-asset-fixture.png`);
      expect(asset.uri).toBe(ASSET_URI);
      // An installed APK without the asset fails here, not inside the save.
      expect(asset.exists).toBe(true);
      expect(asset.type).toBe(galleryFixtures.image.mime);
      expect(await asset.base64()).toBe(galleryFixtures.image.base64);

      const identifier = await Gallery.save(asset);
      saved.add(identifier);
      expect(identifier.startsWith("content://media/")).toBe(true);
      const copy = FileSystem.file(identifier);
      expect(copy.type).toBe(galleryFixtures.image.mime);
      expect(await copy.base64()).toBe(galleryFixtures.image.base64);
      expect(await GalleryTestHooks.inspectAsset(identifier)).toMatchObject({
        found: true,
        mediaKind: "image",
        decodable: true,
      });

      // The asset is untouched and still reads back after the save.
      expect(asset.exists).toBe(true);
      expect(await asset.base64()).toBe(galleryFixtures.image.base64);
    });
  }
});
