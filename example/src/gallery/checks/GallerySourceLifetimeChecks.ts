import { FileSystem, FileSystemError, Gallery, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { galleryFixtures } from "./galleryFixtures";

/** Under Documents so Files can be pinned to it with `initialDirectory` (ADR-0025). */
function root() {
  return FileSystem.createDirectory(`${FileSystem.documentDirectory}ag7-gallery-source/`);
}

/** The app's own container root; a picked source outside it came from another provider. */
function sandboxRoot() {
  return FileSystem.documentDirectory.replace(/Documents\/$/, "");
}

/**
 * AG-7 iOS driver: backend and source lifetime. `saveLocal` exercises the sandbox-local
 * source path (kept as an explicit contrast to the scoped-provider path, both going through
 * the same `Gallery.save` call). `pickAndSave` lets the user choose a real file through the
 * system Files chooser in `mode: 'open'` (no copy), keeping the returned scoped-access `File`
 * alive across the whole async `Gallery.save` transaction, then saves it — proving the
 * library's security-scoped access lives long enough for the Photos transaction rather than
 * being inferred from a sandbox-only save. Files opens pinned to the owned fixture folder so
 * the flow's walk to the provider file starts from a known place; the rows report whether the
 * picked source lies outside this app's container. Owned fixtures live under a dedicated
 * subtree, removed by cleanup().
 */
export class GallerySourceLifetimeChecks {
  /** Photos identifiers this process saved, reported by cleanup so a flow's report can record them. */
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
    const file = FileSystem.createFile(`${root().uri}${galleryFixtures.image.name}`);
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

  /** The user selects a file through the real Files chooser; nothing here scripts the pick. */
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
      // The picked File is held in this local variable across the whole async Gallery.save
      // call, so its scoped access must stay valid for the entire Photos transaction.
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
