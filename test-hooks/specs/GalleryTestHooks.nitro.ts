import type { HybridObject } from "react-native-nitro-modules";

import type { GalleryAssetInspection } from "../types/GalleryAssetInspection";
import type { GalleryReadAuthorization } from "../types/GalleryReadAuthorization";

/**
 * Test-only media-library readback and removal of owned assets.
 * Import from `react-native-nitro-file-manager/src/testing`.
 *
 * iOS: both methods need read/write library authorization, granted as test setup; deleting
 * shows the system's confirmation alert, which the test must answer.
 */
export interface GalleryTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** The app's read/write library authorization right now. */
  readonly readAuthorization: GalleryReadAuthorization;

  /**
   * Look up an asset by the identifier `Gallery.save` returned; an unknown or removed one
   * resolves `found: false`.
   * @throws `permissionDenied` on iOS without read authorization.
   */
  inspectAsset(identifier: string): Promise<GalleryAssetInspection>;

  /**
   * Remove these assets and resolve with how many the library still held; others are skipped.
   * iOS asks the user to confirm, and a refusal rejects `permissionDenied`. An empty list
   * resolves 0 and shows nothing.
   */
  deleteAssets(identifiers: Array<string>): Promise<number>;
}
