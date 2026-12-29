// Exercise the actual published declarations after `bun run build`.
import {
  File,
  Directory,
  FileHandle,
  FileSystemClient,
  PickerClient,
  SharingClient,
  GalleryClient,
  NetworkClient,
  WatchSubscription,
} from "../../lib/typescript/module/src/index";
import type {
  ByteProgress,
  CaptureDate,
  CaptureLocation,
  DirectoryCreateOptions,
  EntryCreateOptions,
  FileCreateOptions,
  FileSystemEntry,
  MediaKind,
  PickerRegistration,
  PickMediaAndroidOptions,
  PickMediaFilesOptions,
  PickMediaOptions,
  BackgroundDownloadOptions,
  BackgroundTransferAndroidOptions,
  BackgroundTransferNotificationOptions,
  BackgroundUploadOptions,
  GallerySaveAndroidOptions,
  GallerySaveIosOptions,
  GallerySaveOptions,
  ShareIosOptions,
  ShareOptions,
  ShareProgress,
} from "../../lib/typescript/module/src/index";
import {
  createMockFile,
  createMockDirectory,
  createMockFileHandle,
  createMockPicker,
  createMockSharing,
  createMockGallery,
  createMockNetwork,
  createMockWatchSubscription,
  FileSystem,
} from "../../lib/typescript/module/src/mock/index";

declare const native: never;

// @ts-expect-error Files are obtained from FileSystem, directories, or Picker.
new File();

// @ts-expect-error Native specs cannot be passed through the public API.
new File(native);

// @ts-expect-error Direct construction is internal.
new Directory(native);

// @ts-expect-error Direct construction is internal.
new FileHandle(native);

// @ts-expect-error Direct construction is internal.
new FileSystemClient(native);

// @ts-expect-error Direct construction is internal.
new PickerClient();

// @ts-expect-error Native specs cannot be passed through the public API.
new PickerClient(native);

// @ts-expect-error Direct construction is internal.
new SharingClient(native);

// @ts-expect-error Direct construction is internal.
new GalleryClient(native);

// @ts-expect-error Direct construction is internal.
new NetworkClient(native);

// @ts-expect-error Direct construction is internal.
new WatchSubscription(native, () => {});

// @ts-expect-error Internal factories must be stripped from published declarations.
void File.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void Directory.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void FileHandle.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void FileSystemClient.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void PickerClient.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void SharingClient.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void GalleryClient.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void NetworkClient.fromNative;

// @ts-expect-error Internal factories must be stripped from published declarations.
void WatchSubscription.fromNative;

// @ts-expect-error A native constructor parameter must not be extractable.
export type NativeFile = ConstructorParameters<typeof File>[0];

// Private constructors must not add private instance fields that prohibit structural mocks.
export const file: File = createMockFile("file:///consumer.txt");

export const directory: Directory = createMockDirectory("file:///consumer/");

export const handle: FileHandle = createMockFileHandle();

export const fileSystem: FileSystemClient = FileSystem;

// The root builds objects with file() and directory(); creating on disk is Directory's.
export const rootFile: File = fileSystem.file("file:///consumer.txt");

export const rootDirectory: Directory = fileSystem.directory("file:///consumer/");

// Each kind takes only the creation options it honours.
file.create({ intermediates: true, overwrite: true });

directory.create({ intermediates: true, idempotent: true });

// @ts-expect-error A file has no idempotent creation; overwrite decides an existing file.
file.create({ idempotent: true });

// @ts-expect-error A directory is never overwritten; idempotent keeps an existing one.
directory.create({ overwrite: true });

declare const someEntry: FileSystemEntry;

someEntry.create({ intermediates: true });

// @ts-expect-error The base takes only intermediates; narrow to File or Directory first.
someEntry.create({ overwrite: true });

// The base creation options are public, and both kinds' options are assignable to them.
export const baseCreateOptions: EntryCreateOptions = { intermediates: true };

someEntry.create(baseCreateOptions);

declare const fileCreateOptions: FileCreateOptions;

declare const directoryCreateOptions: DirectoryCreateOptions;

someEntry.create(fileCreateOptions);

someEntry.create(directoryCreateOptions);

// A share's progress is byte progress, so one handler can render both.
declare const shareProgress: ShareProgress;

export const shareBytes: ByteProgress = shareProgress;

// iOS-only share sheet settings live under `ios` (ADR-0029).
const shareIosOptions: ShareIosOptions = {
  excludedActivityTypes: ["com.apple.UIKit.activity.AirDrop"],
};

export const iosShareOptions: ShareOptions = { ios: shareIosOptions };

// A Gallery album is a platform option: a folder on Android, a Photos album on iOS (ADR-0044).
const galleryAndroidOptions: GallerySaveAndroidOptions = { album: "MyApp" };

const galleryIosOptions: GallerySaveIosOptions = { album: "MyApp" };

export const gallerySaveOptions: GallerySaveOptions = {
  android: galleryAndroidOptions,
  ios: galleryIosOptions,
};

// @ts-expect-error The album is per platform, never one top-level option (ADR-0029, ADR-0044).
export const flatAlbum: GallerySaveOptions = { album: "MyApp" };

// Android-only notification words for background transfers, under `android` (ADR-0029).
export const transferAndroidOptions: BackgroundTransferAndroidOptions = {
  notification: { title: "Downloading report", description: "Q4 PDF" },
};

const notificationText: BackgroundTransferNotificationOptions = { title: "Uploading photo" };

export const downloadWithNotification: BackgroundDownloadOptions = {
  id: "q4-report",
  android: transferAndroidOptions,
};

export const uploadWithNotification: BackgroundUploadOptions = {
  id: "photo",
  android: { notification: notificationText },
};

// @ts-expect-error Android ignores a chooser title for shares, so there is no title (ADR-0008).
export const shareTitle: ShareOptions = { android: { title: "Share report" } };

// @ts-expect-error Android has no creation time, so no entry reports one (ADR-0029).
void file.creationTime;

// @ts-expect-error Metadata snapshots carry no creation time either.
void file.info().creationTime;

// @ts-expect-error The root has no createFile; FileSystem.file() touches no disk.
void fileSystem.createFile;

// @ts-expect-error The root has no createDirectory; FileSystem.directory() touches no disk.
void fileSystem.createDirectory;

export const picker: PickerClient = createMockPicker();

export const sharing: SharingClient = createMockSharing();

export const gallery: GalleryClient = createMockGallery();

export const network: NetworkClient = createMockNetwork();

export const watcher: WatchSubscription = createMockWatchSubscription(() => {});

export const registrations: Promise<Array<PickerRegistration>> = picker.listRegistrations();

// Media picks: kinds are only images and videos, and only the multiple pick takes a limit.
export const mediaKinds: Array<MediaKind> = ["image", "video"];

// @ts-expect-error The photo picker offers images and videos only.
export const audioKind: MediaKind = "audio";

export const mediaOptions: PickMediaOptions = { kinds: ["video"], onImportStart: () => {} };

export const mediaFilesOptions: PickMediaFilesOptions = { ...mediaOptions, limit: 5 };

export const pickedMedia: Promise<File | undefined> = picker.pickMediaFile(mediaOptions);

export const pickedMediaFiles: Promise<Array<File>> = picker.pickMediaFiles(mediaFilesOptions);

export const mediaAndroidOptions: PickMediaAndroidOptions = { requestLocation: true };

void picker.pickMediaFiles({ limit: 2, android: mediaAndroidOptions });

// @ts-expect-error The location request is Android-only, so it sits under android.
void picker.pickMediaFile({ requestLocation: true });

// @ts-expect-error A single media pick has no limit.
void picker.pickMediaFile({ limit: 2 });

// @ts-expect-error Media picks always import a copy; there is no mode.
void picker.pickMediaFiles({ mode: "open" });

// The background download surface: a required id, a plain record, and a writable flag on the mock.
export const backgroundFile: Promise<File> = network.backgroundDownload("https://x.test/a", file, {
  id: "a",
});

// @ts-expect-error A background download needs an id.
void network.backgroundDownload("https://x.test/a", file, {});

// @ts-expect-error A background download has no resumable option.
void network.backgroundDownload("https://x.test/a", file, { id: "a", resumable: true });

// The resume data of a foreground download arrives while it runs.
void network.download("https://x.test/a", file, {
  resumable: true,
  onResumeData: (resumeData) => {
    void network.resumeDownload(resumeData, { onResumeData: (next: string) => next });
  },
});

// @ts-expect-error A background download gives no resume data; it resumes by itself.
void network.backgroundDownload("https://x.test/a", file, { id: "a", onResumeData: () => {} });

export const attached: Promise<File> = network.attachBackgroundDownload("a");

export const pendingStates: Promise<Array<"active" | "completed" | "failed">> = network
  .pendingBackgroundDownloads()
  .then((records) => records.map((record) => record.state));

// @ts-expect-error The flag is read-only on the real root.
network.supportsBackgroundDownloads = false;

createMockNetwork().supportsBackgroundDownloads = false;

// The background upload surface: a required id, a reply without a body, and a writable flag on
// the mock.
export const backgroundReply: Promise<{ status: number; headers: Record<string, string> }> =
  network.backgroundUpload(file, "https://x.test/u", {
    id: "a",
    method: "PUT",
    body: { type: "multipart", fields: { album: "a" } },
    allowMetered: false,
  });

// @ts-expect-error A background upload needs an id.
void network.backgroundUpload(file, "https://x.test/u", {});

type BackgroundUploadReply = Awaited<ReturnType<NetworkClient["attachBackgroundUpload"]>>;

// @ts-expect-error A background upload's reply has no body.
export const replyWithBody: BackgroundUploadReply = { status: 200, headers: {}, body: "" };

export const uploadStates: Promise<Array<"active" | "completed" | "failed">> = network
  .pendingBackgroundUploads()
  .then((records) => records.map((record) => record.state));

// @ts-expect-error The flag is read-only on the real root.
network.supportsBackgroundUploads = false;

createMockNetwork().supportsBackgroundUploads = false;

// Byte writes take views as well as buffers, on the public classes and on their mocks.
export async function writeViews(view: Uint8Array): Promise<void> {
  handle.writeBytes(view);
  createMockFileHandle().writeBytes(new DataView(view.buffer, 1));
  await file.writeBytes(view.subarray(1), { append: true });
  await createMockFile("file:///consumer.bin").writeBytes(view);
}

// Handles set the file length in place, on the public class and on its mock.
export function truncateTo(size: number): void {
  handle.truncate(size);
  createMockFileHandle().truncate.mockImplementation(() => {});
}

// A capture date names an instant only together with its offset.
export async function capturedAt(photo: File): Promise<number | undefined> {
  const date: CaptureDate | undefined = await photo.captureDate();

  if (date?.offset !== undefined) {
    const instant: number = date.epochMs;

    return instant;
  }

  // @ts-expect-error Without an offset there is no instant.
  const missing: number = date?.epochMs;

  return missing;
}

createMockFile("file:///photo.jpg").captureDate.mockResolvedValue({
  local: "2026-10-18T12:05:00",
  offset: undefined,
  epochMs: undefined,
});

// A capture location has both coordinates or does not exist.
export async function takenAt(photo: File): Promise<[number, number] | undefined> {
  const location: CaptureLocation | undefined = await photo.captureLocation();

  // @ts-expect-error A photo may record no location.
  void location.latitude;

  return location === undefined ? undefined : [location.latitude, location.longitude];
}

createMockFile("file:///photo.jpg").captureLocation.mockResolvedValue({
  latitude: 1.557,
  longitude: 110.344,
});

// @ts-expect-error A location needs both coordinates.
createMockFile("file:///photo.jpg").captureLocation.mockResolvedValue({ latitude: 1.557 });

export function read(entry: File | Directory): Promise<string> | undefined {
  if (entry instanceof File) {
    return entry.text();
  }

  if (entry instanceof Directory) {
    return undefined;
  }

  return undefined;
}
