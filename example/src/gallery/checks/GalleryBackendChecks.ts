import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";

import { galleryFixtures } from "./galleryFixtures";

const ASSET_NAME = "gallery-asset-fixture.png";

function root() {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}ag7-gallery-backends/`);
}

/**
 * AG-7 Android driver: local, content:// and asset:// backends. Each leg keeps its source
 * available through the call and re-reads it afterward, and compares the saved copy's exact
 * bytes/MIME against the same fixture constant the source was written from — never against the
 * source after saving. Owned fixtures live under a dedicated subtree, removed by cleanup();
 * created MediaStore rows are tracked and removed by cleanup().
 */
export class GalleryBackendChecks {
  private destinations: Array<string> = [];

  async prepare(): Promise<Array<string>> {
    await this.cleanup();
    const directory = root();
    directory.create();

    const local = directory.createFile(galleryFixtures.image.name);
    await local.writeBase64(galleryFixtures.image.base64);

    return [
      "ag7 baseline: ready",
      `ag7 local fixture MIME: ${local.type}`,
      `ag7 local fixture bytes verified: ${(await local.base64()) === galleryFixtures.image.base64}`,
    ];
  }

  async saveLocal(): Promise<Array<string>> {
    const label = "ag7-local";
    const file = FileSystem.createFile(`${root().uri}${galleryFixtures.image.name}`);

    try {
      const identifier = await Gallery.save(file);
      this.destinations.push(identifier);
      const saved = FileSystem.createFile(identifier);

      return [
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} saved MIME: ${saved.type}`,
        `${label} saved bytes match fixture: ${(await saved.base64()) === galleryFixtures.image.base64}`,
        `${label} original intact: ${(await file.base64()) === galleryFixtures.image.base64}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [`${label} outcome: rejected: ${code}`, `${label} settlements: 1`];
    }
  }

  async saveContent(): Promise<Array<string>> {
    const label = "ag7-content";
    const local = FileSystem.createFile(`${root().uri}${galleryFixtures.image.name}`);
    const contentUri = local.contentUri();
    const contentFile = FileSystem.createFile(contentUri);

    try {
      const identifier = await Gallery.save(contentFile);
      this.destinations.push(identifier);
      const saved = FileSystem.createFile(identifier);

      return [
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} source scheme: ${contentUri.startsWith("content://") ? "content" : contentUri}`,
        `${label} saved MIME: ${saved.type}`,
        `${label} saved bytes match fixture: ${(await saved.base64()) === galleryFixtures.image.base64}`,
        `${label} content source still resolves: ${FileSystem.createFile(contentUri).exists}`,
        `${label} local original intact: ${(await local.base64()) === galleryFixtures.image.base64}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [`${label} outcome: rejected: ${code}`, `${label} settlements: 1`];
    }
  }

  /**
   * Requires `gallery-asset-fixture.png` to be packaged under
   * example/android/app/src/main/assets/ — an installed-APK asset, not a Metro-served file, so
   * this leg needs a native rebuild/reinstall before it can run. See the AG-7 Android QA report.
   */
  async saveAsset(): Promise<Array<string>> {
    const label = "ag7-asset";
    const assetFile = FileSystem.createFile(`${FileSystem.bundleDirectory}${ASSET_NAME}`);

    try {
      const beforeBase64 = await assetFile.base64();
      const identifier = await Gallery.save(assetFile);
      this.destinations.push(identifier);
      const saved = FileSystem.createFile(identifier);

      return [
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} saved MIME: ${saved.type}`,
        `${label} saved bytes match asset: ${(await saved.base64()) === beforeBase64}`,
        `${label} asset still resolves: ${assetFile.exists}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [`${label} outcome: rejected: ${code}`, `${label} settlements: 1`];
    }
  }

  async cleanup(): Promise<Array<string>> {
    let removed = 0;

    for (const uri of this.destinations.splice(0)) {
      await FileSystem.createFile(uri).remove({ idempotent: true });
      removed += 1;
    }

    await root().remove({ idempotent: true });

    return [
      `ag7 cleanup saved media removed: ${removed}`,
      `ag7 cleanup sources absent: ${!root().exists}`,
    ];
  }
}
