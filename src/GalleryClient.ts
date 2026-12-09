import { FileSystemError } from "./errors/FileSystemError";
import type { File } from "./File";
import { guardAsync } from "./internal/guard";
import { entryReference } from "./internal/listedEntries";
import { nativeFileOf } from "./internal/nativeFiles";
import { readSlot } from "./internal/readSlot";
import type { Gallery as GallerySpec } from "./specs/Gallery.nitro";
import type { GallerySaveOptions } from "./types/GallerySaveOptions";
import type { GallerySaveRequest } from "./types/GallerySaveRequest";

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
   * @param options Android-only settings, such as the album to save into; see
   * {@linkcode GallerySaveOptions}.
   * @returns An opaque identifier after saving completes: a Photos local identifier
   * on iOS, or a content URI on Android. Do not treat it as a portable file path.
   * @throws `FileSystemError` with `invalidArgument` for foreign/directory/non-media
   * inputs, `invalidPath` for an `android.album` that is not one folder name (on both
   * platforms, before permission is requested), `notFound` for missing files, `permissionDenied` for denied access or a
   * missing iOS usage description, and `unsupported` below Android API 29 (see
   * {@linkcode GalleryClient.supportsSave}). Other native failures retain their
   * filesystem error codes.
   */
  save(file: File, options?: GallerySaveOptions): Promise<string> {
    return guardAsync(() => {
      const native = nativeOf(this);
      const entry = entryReference(nativeFileOf(file));

      return native.save(entry, saveRequestOf(options));
    });
  }
}

/** The longest album name, in UTF-8 bytes: one path component, as native checks it. */
const ALBUM_BYTE_LIMIT = 255;

/**
 * Validates `android.album` on both platforms (ADR-0029). Native gets no request without an album,
 * so a save without one is the save it always was.
 */
function saveRequestOf(options: GallerySaveOptions | undefined): GallerySaveRequest | undefined {
  const album = options?.android?.album;

  if (album === undefined) {
    return undefined;
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Gallery.save parses untyped caller input here, its one boundary
  if (typeof album !== "string") {
    throw new FileSystemError("invalidArgument", "android.album must be a string");
  }

  if (!isFolderName(album)) {
    throw new FileSystemError(
      "invalidPath",
      `android.album must be one folder name: not . or .., without / or \\ or control characters, and at most ${ALBUM_BYTE_LIMIT} UTF-8 bytes`,
    );
  }

  return { androidAlbum: album };
}

/** One path component, as Android's folder check accepts it. */
function isFolderName(name: string): boolean {
  if (name === "" || name === "." || name === "..") {
    return false;
  }

  const separatorOrControl = Array.from(name).some((character) => {
    const code = character.charCodeAt(0);

    return character === "/" || character === "\\" || code < 0x20 || code === 0x7f;
  });

  return !separatorOrControl && new TextEncoder().encode(name).length <= ALBUM_BYTE_LIMIT;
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
