import type { HybridObject } from "react-native-nitro-modules";

import type { EntryReference } from "../types/EntryReference";
import type { GallerySaveRequest } from "../types/GallerySaveRequest";

/** Native media-library saving, exposed through GalleryClient.save. */
export interface Gallery extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /**
   * Whether this device can save to the media library: `true` on iOS and on Android API 29 and
   * later.
   */
  readonly supportsSave: boolean;

  /**
   * Copy an image or video into the media library and return its opaque identifier. Android saves
   * into `options.androidAlbum` below `Pictures/`, iOS into the Photos album `options.iosAlbum`;
   * each ignores the other's.
   */
  save(file: EntryReference, options?: GallerySaveRequest): Promise<string>;
}
