import { FileSystemError } from "./errors/FileSystemError";
import type { File } from "./File";
import { hasControlCharacter } from "./internal/controlCharacters";
import { isEntryName } from "./internal/entryName";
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
   * Copy one image or video into the device's media library as a new asset, without transcoding.
   * Keep the source and its provider access available and unchanged until this settles; the
   * original stays, and removing it later does not remove the asset. MIME eligibility is checked
   * before permission is requested, but the OS may still reject unsupported or corrupt media.
   * iOS requires `NSPhotoLibraryAddUsageDescription` and requests add-only access; with
   * `ios.album` it requires `NSPhotoLibraryUsageDescription` and requests full library access,
   * which Limited access also satisfies. Android requires API 29 or later and requests no storage
   * permission.
   * @param file One File created by this library.
   * @param options Platform settings, such as the album to save into; see
   * {@linkcode GallerySaveOptions}.
   * @returns An opaque identifier: a Photos local identifier on iOS, a content URI on Android.
   * Not a portable file path.
   * @throws `FileSystemError` with `invalidArgument` for foreign/directory/non-media inputs, an
   * `android.album` that is not a string, or an `ios.album` that is not a non-empty title without
   * control characters; `invalidPath` for an `android.album` that is not one folder name (album
   * checks run on both platforms, before permission is requested); `notFound` for missing
   * files; `permissionDenied` for denied access or a missing iOS usage description; `unsupported`
   * below Android API 29 (see {@linkcode GalleryClient.supportsSave}). Other native failures
   * retain their filesystem error codes.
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

/** Validated on both platforms (ADR-0029); without an album, native gets no request. */
function saveRequestOf(options: GallerySaveOptions | undefined): GallerySaveRequest | undefined {
  const androidAlbum = androidAlbumOf(options?.android?.album);
  const iosAlbum = iosAlbumOf(options?.ios?.album);

  if (androidAlbum === undefined && iosAlbum === undefined) {
    return undefined;
  }

  return { androidAlbum, iosAlbum };
}

function androidAlbumOf(album: string | undefined): string | undefined {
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

  return album;
}

function iosAlbumOf(album: string | undefined): string | undefined {
  if (album === undefined) {
    return undefined;
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Gallery.save parses untyped caller input here, its one boundary
  if (typeof album !== "string") {
    throw new FileSystemError("invalidArgument", "ios.album must be a string");
  }

  if (album === "" || hasControlCharacter(album)) {
    throw new FileSystemError(
      "invalidArgument",
      "ios.album must be a non-empty title without control characters",
    );
  }

  return album;
}

/** One folder name on both platforms, as Android's folder check accepts it. */
function isFolderName(name: string): boolean {
  return (
    isEntryName(name) &&
    !name.includes("\\") &&
    new TextEncoder().encode(name).length <= ALBUM_BYTE_LIMIT
  );
}

const NATIVE_GALLERY = Symbol("nativeGallery");

type Attached = { readonly [NATIVE_GALLERY]?: GallerySpec };

function nativeOf(gallery: GalleryClient): GallerySpec {
  // SAFETY: only the constructor defines the symbol, always with a GallerySpec; foreign objects and
  // copies read undefined.
  const native = readSlot(gallery as Attached, NATIVE_GALLERY);

  if (native === undefined) {
    throw new TypeError("Expected the Gallery exported by react-native-nitro-file-manager");
  }

  return native;
}
