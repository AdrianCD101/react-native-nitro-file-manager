import type { HybridObject } from "react-native-nitro-modules";

import type { GalleryAssetInspection } from "../types/GalleryAssetInspection";
import type { GalleryReadAuthorization } from "../types/GalleryReadAuthorization";

/**
 * Test-only seams into the media library. Not part of the public API: it exists
 * so the on-device harness and the QA drivers can read back what `Gallery.save`
 * stored and remove the assets they own, which the add-only product API cannot
 * do. Import it from `react-native-nitro-file-manager/src/testing`.
 *
 * On iOS both methods need read/write library authorization, granted as test
 * setup (the example app carries `NSPhotoLibraryUsageDescription` for that);
 * `Gallery.save` keeps asking for add-only access only. Deleting on iOS shows the
 * system's own confirmation alert, which the test must answer.
 */
export interface GalleryTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** The app's read/write library authorization right now. */
  readonly readAuthorization: GalleryReadAuthorization;

  /**
   * Look one asset up by the identifier `Gallery.save` returned. An unknown or
   * removed identifier resolves with `found: false`; it does not reject.
   * @throws `permissionDenied` on iOS without read authorization.
   */
  inspectAsset(identifier: string): Promise<GalleryAssetInspection>;

  /**
   * Remove the assets with these identifiers and resolve with how many the library
   * still held. Identifiers it no longer holds are skipped. iOS asks the user to
   * confirm; a refusal rejects `permissionDenied`. An empty list resolves with 0
   * and shows nothing.
   */
  deleteAssets(identifiers: Array<string>): Promise<number>;
}
