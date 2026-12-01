import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";

import { galleryFixtures } from "./galleryFixtures";

function root() {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}ag3-gallery-permission/`);
}

/**
 * AG-3 iOS driver: authorization and recovery. Each `save*` call attempts the real
 * `Gallery.save` on the owned valid-image fixture; the actual Photos add-only authorization
 * state (not-determined/granted/denied) is driven from outside this driver via
 * `settings-permissions` or by answering the real system prompt, never simulated here. Owned
 * fixtures live under a dedicated subtree, removed by cleanup().
 */
export class GalleryPermissionChecks {
  async prepare(): Promise<Array<string>> {
    await this.cleanup();
    const directory = root();
    directory.create();

    const image = directory.createFile(galleryFixtures.image.name);
    await image.writeBase64(galleryFixtures.image.base64);

    return ["ag3 baseline: ready", `ag3 fixture MIME: ${image.type}`];
  }

  async save(label: string): Promise<Array<string>> {
    const file = FileSystem.createFile(`${root().uri}${galleryFixtures.image.name}`);
    const beforeBase64 = await file.base64();

    try {
      const identifier = await Gallery.save(file);

      return [
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} identifier nonempty: ${identifier.length > 0}`,
        `${label} identifier: ${identifier}`,
        `${label} original intact: ${(await file.base64()) === beforeBase64}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [
        `${label} outcome: rejected: ${code}`,
        `${label} settlements: 1`,
        `${label} original intact: ${(await file.base64()) === beforeBase64}`,
      ];
    }
  }

  async cleanup(): Promise<Array<string>> {
    await root().remove({ idempotent: true });

    return [`ag3 cleanup sources absent: ${!root().exists}`];
  }
}
