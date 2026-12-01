import type { GalleryClient } from "../GalleryClient";
import { mockAsync } from "./mockMethod";

/**
 * Fresh {@linkcode GalleryClient} mock. Configure save.mockResolvedValue(identifier)
 * or save.mockRejectedValue(error). Does not request permission or save media.
 */
export function createMockGallery(): jest.Mocked<GalleryClient> {
  return { save: mockAsync<GalleryClient["save"]>("Gallery.save") };
}

/** Consumer replacement for Gallery; reset with {@linkcode createMockGallery}. */
export const Gallery = createMockGallery();
