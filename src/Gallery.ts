import { NitroModules } from "react-native-nitro-modules";

import { GalleryClient } from "./GalleryClient";
import type { Gallery as GallerySpec } from "./specs/Gallery.nitro";

/** Save images and videos to the device's media library. @see {@linkcode GalleryClient} */
export const Gallery = GalleryClient.fromNative(
  NitroModules.createHybridObject<GallerySpec>("Gallery"),
);
