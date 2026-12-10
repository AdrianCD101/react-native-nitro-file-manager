import { FileSystem, FileSystemError, Gallery, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { galleryFixtures } from "./galleryFixtures";

// Under Documents so Files can be pinned to it with `initialDirectory` (ADR-0025).
function root() {
  return FileSystem.directory(`${FileSystem.documentDirectory}ag7-gallery-source/`);
}

// A picked source outside this came from another provider.
function sandboxRoot() {
  return FileSystem.documentDirectory.replace(/Documents\/$/, "");
}

// AG-7, iOS. `saveLocal` is the sandbox-local contrast to the scoped-provider `pickAndSave`.
export class GallerySourceLifetimeChecks {
  // Reported by cleanup so a flow's report can record them.
  private saved: Array<string> = [];

  async prepare(): Promise<Array<string>> {
    await this.cleanup();
    const directory = root();
    directory.create();

    const local = directory.createFile(galleryFixtures.image.name);
    await local.writeBase64(galleryFixtures.image.base64);

    return [
      "ag7 baseline: ready",
      `ag7 local fixture MIME: ${local.type}`,
      "ag7 hint: Files opens in ag7-gallery-source; browse to another provider and pick an image",
    ];
  }

  async saveLocal(): Promise<Array<string>> {
    const label = "ag7-local";
    const file = FileSystem.file(`${root().uri}${galleryFixtures.image.name}`);
    const beforeBase64 = await file.base64();

    try {
      const identifier = await Gallery.save(file);
      this.saved.push(identifier);

      return [
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} identifier nonempty: ${identifier.length > 0}`,
        `${label} original intact: ${(await file.base64()) === beforeBase64}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [`${label} outcome: rejected: ${code}`, `${label} settlements: 1`];
    }
  }

  async pickAndSave(): Promise<Array<string>> {
    const label = "ag7-provider";
    let picked: File | undefined;

    try {
      picked = await Picker.pickFile({
        types: ["image/*"],
        mode: "open",
        initialDirectory: root(),
      });
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [`${label} pick outcome: rejected: ${code}`];
    }

    if (!picked) {
      return [`${label} pick outcome: dismissed`];
    }

    const beforeBase64 = await picked.base64();

    const provenance = [
      `${label} source name: ${picked.basename}`,
      `${label} source size: ${picked.size}`,
      `${label} source outside sandbox: ${!picked.uri.startsWith(sandboxRoot())}`,
    ];

    try {
      // Held across the whole save, so its scoped access must outlive the Photos transaction.
      const identifier = await Gallery.save(picked);
      this.saved.push(identifier);

      return [
        `${label} pick outcome: picked`,
        ...provenance,
        `${label} outcome: saved`,
        `${label} settlements: 1`,
        `${label} identifier nonempty: ${identifier.length > 0}`,
        `${label} original intact: ${(await picked.base64()) === beforeBase64}`,
        `${label} identifier: ${identifier}`,
      ];
    } catch (error) {
      const code =
        error instanceof FileSystemError ? error.code : `non-FileSystemError: ${String(error)}`;

      return [
        `${label} pick outcome: picked`,
        ...provenance,
        `${label} outcome: rejected: ${code}`,
        `${label} settlements: 1`,
      ];
    }
  }

  async cleanup(): Promise<Array<string>> {
    await root().remove({ idempotent: true });

    return [
      `ag7 cleanup sources absent: ${!root().exists}`,
      `ag7 cleanup photos assets saved this process: ${this.saved.length}`,
      ...this.saved.map(
        (identifier, index) => `ag7 cleanup identifier ${index + 1}: ${identifier}`,
      ),
    ];
  }
}
