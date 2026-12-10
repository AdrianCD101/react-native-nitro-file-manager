import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";
import type { GallerySaveOptions } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { GalleryTestHooks } from "../../../../test-hooks/testing";
import { galleryFixtures } from "./galleryFixtures";

function root() {
  return FileSystem.directory(`${FileSystem.cacheDirectory}ag9-gallery-album/`);
}

function describeError(cause: unknown): string {
  return cause instanceof FileSystemError ? `${cause.code}: ${cause.message}` : String(cause);
}

// AG-9, iOS. Photos authorization is reset from outside before each run. A fresh title per mount
// keeps albums from earlier runs, which only a confirmed delete removes, out of the counts.
export class GalleryAlbumChecks {
  readonly album = `AG-9 ${Date.now()}`;

  private saved: Array<string> = [];

  // Numbers each action, so a later verdict line never matches an earlier one.
  private actions = 0;

  async prepare(): Promise<Array<string>> {
    await root().remove({ idempotent: true });
    const directory = root();
    directory.create();

    const image = directory.createFile(galleryFixtures.image.name);
    await image.writeBase64(galleryFixtures.image.base64);

    return ["ag9 baseline: ready", this.authorization()];
  }

  async save(name: string, options?: GallerySaveOptions): Promise<Array<string>> {
    this.actions += 1;
    const label = `${name} #${this.actions}`;
    const file = FileSystem.file(`${root().uri}${galleryFixtures.image.name}`);
    const started = Date.now();

    try {
      const identifier = await Gallery.save(file, options);
      this.saved.push(identifier);

      return [
        `${label}: saved`,
        `${label} ms: ${Date.now() - started}`,
        `${label} identifier: ${identifier}`,
        this.authorization(),
      ];
    } catch (error) {
      return [
        `${label}: rejected ${describeError(error)}`,
        `${label} ms: ${Date.now() - started}`,
        this.authorization(),
      ];
    }
  }

  async readBack(): Promise<Array<string>> {
    this.actions += 1;
    const label = `ag9 read #${this.actions}`;
    const last = this.saved.at(-1);

    if (last === undefined) {
      return [`${label}: nothing saved yet`, this.authorization()];
    }

    try {
      const asset = await GalleryTestHooks.inspectAsset(last);
      const album = await GalleryTestHooks.inspectAlbum(last, this.album);

      return [
        `${label} asset found: ${asset.found}`,
        `${label} albums with this title: ${album.albumsWithTitle}`,
        `${label} asset in first album: ${album.assetInFirstAlbum}`,
        this.authorization(),
      ];
    } catch (error) {
      return [`${label}: rejected ${describeError(error)}`, this.authorization()];
    }
  }

  async cleanup(): Promise<Array<string>> {
    const rows: Array<string> = [];

    try {
      rows.push(`ag9 cleanup assets removed: ${await GalleryTestHooks.deleteAssets(this.saved)}`);
      this.saved = [];
    } catch (error) {
      rows.push(`ag9 cleanup assets: rejected ${describeError(error)}`);
    }

    try {
      rows.push(`ag9 cleanup albums removed: ${await GalleryTestHooks.deleteAlbums(this.album)}`);
    } catch (error) {
      rows.push(`ag9 cleanup albums: rejected ${describeError(error)}`);
    }

    return rows;
  }

  async removeSource(): Promise<void> {
    await root().remove({ idempotent: true });
  }

  private authorization(): string {
    return `ag9 read/write authorization: ${GalleryTestHooks.readAuthorization}`;
  }
}
