import type { HybridObject } from "react-native-nitro-modules";

import type { EntryReference } from "../types/EntryReference";

/** Native media-library saving, exposed through GalleryClient.save. */
export interface Gallery extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** Copy an image or video into the media library and return its opaque identifier. */
  save(file: EntryReference): Promise<string>;
}
