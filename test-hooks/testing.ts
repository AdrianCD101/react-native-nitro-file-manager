import { NitroModules } from "react-native-nitro-modules";

import type { FileSystemTestHooks as FileSystemTestHooksSpec } from "./specs/FileSystemTestHooks.nitro";
import type { GalleryTestHooks as GalleryTestHooksSpec } from "./specs/GalleryTestHooks.nitro";
import type { NetworkTestHooks as NetworkTestHooksSpec } from "./specs/NetworkTestHooks.nitro";
import type { PickerTestHooks as PickerTestHooksSpec } from "./specs/PickerTestHooks.nitro";
import type { SharingTestHooks as SharingTestHooksSpec } from "./specs/SharingTestHooks.nitro";

/**
 * Test-only picker faults, chooser holds, URI-targeted snapshot-read,
 * directory-list, relocation and grant-release holds, durable kill-window records
 * and the native process witness for the on-device harness. Not exported from the package
 * root and not covered by the Jest mocks; import from
 * `react-native-nitro-file-manager/src/testing` in harness suites only.
 */
export const PickerTestHooks =
  NitroModules.createHybridObject<PickerTestHooksSpec>("PickerTestHooks");

/**
 * Sharing preparation holds (including the after-presentation stage and the release on the
 * next presentation or on the app's move to the background), a simulated background, one-shot
 * copy (disk-full), cleanup and sweep faults, the iOS one-shot
 * Open In refusal and activity-completion error, cleanup and share-presentation counters,
 * and share-cache inspection. @see {@linkcode SharingTestHooksSpec}
 */
export const SharingTestHooks =
  NitroModules.createHybridObject<SharingTestHooksSpec>("SharingTestHooks");

/** Media-library readback and owned-asset removal. @see {@linkcode GalleryTestHooksSpec} */
export const GalleryTestHooks =
  NitroModules.createHybridObject<GalleryTestHooksSpec>("GalleryTestHooks");

export type { GalleryTestHooks as GalleryTestHooksSpec } from "./specs/GalleryTestHooks.nitro";

export type { PickerTestHooks as PickerTestHooksSpec } from "./specs/PickerTestHooks.nitro";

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
 * One-shot transfer holds, and the background download and upload seams: holds of their own, a
 * device reported as unsupported, an app that is not the foreground app, dropped waiters, a
 * dropped system transfer, the Android notification Cancel, the count of upload snapshots and a
 * full reset. @see {@linkcode NetworkTestHooksSpec}
 */
export const NetworkTestHooks =
  NitroModules.createHybridObject<NetworkTestHooksSpec>("NetworkTestHooks");

export type { NetworkTestHooks as NetworkTestHooksSpec } from "./specs/NetworkTestHooks.nitro";

export type { TransferHoldStage } from "./types/TransferHoldStage";

/**
 * Deterministic publish/copy cleanup faults, request holds, cache symlinks and unreadable cache
 * folders; never exported by the consumer mock.
 */
export const FileSystemTestHooks =
  NitroModules.createHybridObject<FileSystemTestHooksSpec>("FileSystemTestHooks");

export type { PublishHostKey } from "./types/PublishHostKey";

export type { MoveHoldStage } from "./types/MoveHoldStage";
