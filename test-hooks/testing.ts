import { NitroModules } from "react-native-nitro-modules";

import type { FileSystemTestHooks as FileSystemTestHooksSpec } from "./specs/FileSystemTestHooks.nitro";
import type { GalleryTestHooks as GalleryTestHooksSpec } from "./specs/GalleryTestHooks.nitro";
import type { NetworkTestHooks as NetworkTestHooksSpec } from "./specs/NetworkTestHooks.nitro";
import type { PickerTestHooks as PickerTestHooksSpec } from "./specs/PickerTestHooks.nitro";
import type { SharingTestHooks as SharingTestHooksSpec } from "./specs/SharingTestHooks.nitro";

/**
 * Picker seams for on-device harness suites only. Nothing in this file is exported from the
 * package root or covered by the Jest mocks.
 */
export const PickerTestHooks =
  NitroModules.createHybridObject<PickerTestHooksSpec>("PickerTestHooks");

/**
 * Share preparation holds, a simulated background, faults, counters and share-cache inspection.
 * @see {@linkcode SharingTestHooksSpec}
 */
export const SharingTestHooks =
  NitroModules.createHybridObject<SharingTestHooksSpec>("SharingTestHooks");

/** Media-library readback and owned-asset removal. @see {@linkcode GalleryTestHooksSpec} */
export const GalleryTestHooks =
  NitroModules.createHybridObject<GalleryTestHooksSpec>("GalleryTestHooks");

export type { GalleryTestHooks as GalleryTestHooksSpec } from "./specs/GalleryTestHooks.nitro";

export type { PickerTestHooks as PickerTestHooksSpec } from "./specs/PickerTestHooks.nitro";

export type { GalleryAlbumInspection } from "./types/GalleryAlbumInspection";

export type { GalleryAssetInspection } from "./types/GalleryAssetInspection";

export type { GalleryMediaKind } from "./types/GalleryMediaKind";

export type { GalleryReadAuthorization } from "./types/GalleryReadAuthorization";

export type { TransferNotificationInspection } from "./types/TransferNotificationInspection";

export type { SharingTestHooks as SharingTestHooksSpec } from "./specs/SharingTestHooks.nitro";

export type { OpenInCallback } from "./types/OpenInCallback";

export type { OpenInCallbackKind } from "./types/OpenInCallbackKind";

export type { ShareBatchRecord } from "./types/ShareBatchRecord";

export type { ShareBatchState } from "./types/ShareBatchState";

export type { SharePresentation } from "./types/SharePresentation";

export type { SharePresentationItem } from "./types/SharePresentationItem";

export type { SharePresentationKind } from "./types/SharePresentationKind";

export type { ShareHoldStage } from "./types/ShareHoldStage";

export type { ShareHoldState } from "./types/ShareHoldState";

export type { ShareHoldStatus } from "./types/ShareHoldStatus";

export type { PickHoldStage } from "./types/PickHoldStage";

export type { PickHoldState } from "./types/PickHoldState";

export type { PickHoldStatus } from "./types/PickHoldStatus";

export type { RelocationHoldAccess } from "./types/RelocationHoldAccess";

export type { NativeProcessIdentity } from "./types/NativeProcessIdentity";

export type { PickHoldRecord } from "./types/PickHoldRecord";

export type { GrantReleaseHoldRecord } from "./types/GrantReleaseHoldRecord";

/**
 * Transfer holds and the background download and upload seams.
 * @see {@linkcode NetworkTestHooksSpec}
 */
export const NetworkTestHooks =
  NitroModules.createHybridObject<NetworkTestHooksSpec>("NetworkTestHooks");

export type { NetworkTestHooks as NetworkTestHooksSpec } from "./specs/NetworkTestHooks.nitro";

export type { TransferHoldStage } from "./types/TransferHoldStage";

/** Publish/copy faults, request holds, cache symlinks and unreadable cache folders. */
export const FileSystemTestHooks =
  NitroModules.createHybridObject<FileSystemTestHooksSpec>("FileSystemTestHooks");

export type { PublishHostKey } from "./types/PublishHostKey";

export type { MoveHoldStage } from "./types/MoveHoldStage";
