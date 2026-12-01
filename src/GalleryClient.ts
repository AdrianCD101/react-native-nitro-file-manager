import type { File } from "./File";
import { guardAsync } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeFileOf } from "./internal/nativeFiles";
import { readSlot } from "./internal/readSlot";
import type { Gallery as GallerySpec } from "./specs/Gallery.nitro";

/** Save files to the device's media library through {@linkcode GalleryClient.save}. */
export class GalleryClient {
  /** @internal */
  static fromNative(native: GallerySpec): GalleryClient {
    return new GalleryClient(native);
  }

  private constructor(native: GallerySpec) {
    Object.defineProperty(this, NATIVE_GALLERY, { value: native });
  }

  /**
   * Whether this device can {@linkcode GalleryClient.save}: `true` on iOS and on Android API 29
   * and later, `false` below. Where it is `false`, a save rejects `unsupported`.
   */
  get supportsSave(): boolean {
    return nativeOf(this).supportsSave;
  }

  /**
   * Copy one image or video into the device's media library. Keep the source and
   * its provider access available and unchanged until this promise settles.
   * Successful saving leaves the original intact; later removing it does not
   * remove the saved asset. Each call creates a new asset.
   *
   * MIME eligibility is checked before requesting permission. The OS may still
   * reject an unsupported or corrupt media resource. No transcoding is performed.
   * iOS requires NSPhotoLibraryAddUsageDescription and requests add-only access.
   * Android requires API 29 or later; no storage permission is requested.
   * @param file One File created by this library.
   * @returns An opaque identifier after saving completes: a Photos local identifier
   * on iOS, or a content URI on Android. Do not treat it as a portable file path.
   * @throws `FileSystemError` with `invalidArgument` for foreign/directory/non-media
   * inputs, `notFound` for missing files, `permissionDenied` for denied access or a
   * missing iOS usage description, and `unsupported` below Android API 29 (see
   * {@linkcode GalleryClient.supportsSave}). Other native failures retain their
   * filesystem error codes.
   */
  save(file: File): Promise<string> {
    return guardAsync(() => nativeOf(this).save(entryReference(nativeFileOf(file))));
  }
}

const NATIVE_GALLERY = Symbol("nativeGallery");

type Attached = { readonly [NATIVE_GALLERY]?: GallerySpec };

function nativeOf(gallery: GalleryClient): GallerySpec {
  // SAFETY: only the constructor defines the symbol, always with a GallerySpec; foreign objects and copies read undefined.
  const native = readSlot(gallery as Attached, NATIVE_GALLERY);

  if (native === undefined) {
    throw new TypeError("Expected the Gallery exported by react-native-nitro-file-manager");
  }

  return native;
}
