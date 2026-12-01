import type { GalleryClient } from "../GalleryClient";
import { mockAsync } from "./mockMethod";

/**
 * The {@linkcode GalleryClient} mock. `supportsSave` is writable here, so a test can play a
 * device that cannot save to the media library.
 */
export type MockGallery = Omit<jest.Mocked<GalleryClient>, "supportsSave"> & {
  supportsSave: boolean;
};

/**
 * Fresh {@linkcode GalleryClient} mock. `supportsSave` is `true`. Configure
 * save.mockResolvedValue(identifier) or save.mockRejectedValue(error). Does not request
 * permission or save media.
 */
export function createMockGallery(): MockGallery {
  return { supportsSave: true, save: mockAsync<GalleryClient["save"]>("Gallery.save") };
}

/** Consumer replacement for Gallery; reset with {@linkcode createMockGallery}. */
export const Gallery = createMockGallery();
