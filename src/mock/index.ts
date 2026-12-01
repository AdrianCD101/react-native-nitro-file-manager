/// <reference types="jest" preserve="true" />

export { FileSystem, createMockFileSystem } from "./FileSystem";

export type { MockFileSystem } from "./FileSystem";

export { createMockFile } from "./createMockFile";

export { createMockDirectory } from "./createMockDirectory";

export { createMockFileHandle } from "./createMockFileHandle";

export { Picker, createMockPicker } from "./Picker";

export { Sharing, createMockSharing } from "./Sharing";

export { Gallery, createMockGallery } from "./Gallery";

export type { MockGallery } from "./Gallery";

export { Network, createMockNetwork, replayTransfer } from "./Network";

export type { MockNetwork, MockTransfer } from "./Network";

export { NetworkClient } from "../NetworkClient";

export { GalleryClient } from "../GalleryClient";

export type { ShareOutcome } from "../types/ShareOutcome";

export type { ShareResult } from "../types/ShareResult";

export { createMockWatchSubscription } from "./createMockWatchSubscription";

export type { MockWatchSubscription } from "./createMockWatchSubscription";

// The mock replaces the whole package in consumer tests, so every runtime export
// of the package is available here too. The classes are real but the mock
// builders return plain objects, so narrow with `isDirectory`, not `instanceof`.
export { FileSystemFactory } from "../FileSystemFactory";

export { FileSystemEntry } from "../FileSystemEntry";

export { File } from "../File";

export { Directory } from "../Directory";

export { FileHandle } from "../FileHandle";

export { WatchSubscription } from "../WatchSubscription";

export { PickerClient } from "../PickerClient";

export type { PickerRegistration } from "../types/PickerRegistration";

export { SharingClient } from "../SharingClient";

export { FileSystemError } from "../errors/FileSystemError";

export { Paths } from "../paths/Paths";

export { FILE_SYSTEM_ERROR_CODES } from "../types/FileSystemErrorCode";
