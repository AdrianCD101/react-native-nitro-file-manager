import type { HybridObject } from "react-native-nitro-modules";

import type { MoveHoldStage } from "../types/MoveHoldStage";
import type { PublishHostKey } from "../types/PublishHostKey";

/** Test-only one-shot publish/copy faults and first-chunk barriers. */
export interface FileSystemTestHooks extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** iOS only; create an owned Documents-to-cache symlink and return its folder name. */
  preparePublishFolderSymlink(): string;
  /** Remove that symlink and its empty cache target. Leaves unrelated entries untouched. */
  removePublishFolderSymlink(): void;
  /**
   * Create a symlink at `linkUri` that points to the path of `targetUri`, so a test can reach a
   * folder through an alias. Both are `file://` URIs inside the cache directory. Throws
   * invalidArgument for a path outside it, the URI parser's code for any other URI, and
   * alreadyExists when `linkUri` is taken. Removing the folder that holds the link unlinks it
   * without following it.
   */
  createCacheSymlink(linkUri: string, targetUri: string): void;
  /**
   * Make the folder at `folderUri`, inside the cache directory, unreadable (mode 0o100: entries
   * inside are still reachable by path) or readable again (0o700), so a test can relocate an
   * entry whose parent folder cannot be opened, as with a picked item whose parent lies outside
   * its grant. Make it readable again before removing it: removal lists each folder. Throws as
   * `createCacheSymlink` does, or with the `chmod` failure's code.
   */
  setCacheFolderReadable(folderUri: string, readable: boolean): void;
  /** iOS only; the next publish behaves as if this host key were missing. */
  missingPublishHostKey(key: PublishHostKey): void;
  /** The next copy request's cleanup throws permissionDenied before removal. Claimed once per request. */
  failNextCopyCleanup(): void;
  /** Clear an unclaimed copy cleanup fault. Safe in finally; does not affect a running request. */
  resetCopyCleanupFault(): void;
  /** iOS only; the next directory replacement swap reports ENOTSUP to exercise its rename fallback. */
  forceNextCopySwapFallback(): void;
  /** iOS only; clear an unclaimed swap fault. Safe in finally. */
  resetCopySwapFallback(): void;
  /**
   * The next `file://` move's rename fails with EXDEV, as if it crossed volumes, so the move
   * copies and then removes its source. Claimed by the next rename attempt.
   */
  forceNextMoveAcrossVolumes(): void;
  /** Clear an unclaimed cross-volume move fault. Safe in finally. */
  resetMoveAcrossVolumes(): void;
  /**
   * Park a local move at the named stage, or resume it on timeout. `before-rename` is after the
   * destination check and before the rename; `after-rename` is after the syscall and before
   * commit; the removal stages park after the first child.
   */
  holdNextMoveAt(stage: MoveHoldStage, timeoutMs: number): void;
  /** Wait for the move to reach the armed pause. */
  awaitMoveHold(stage: MoveHoldStage, timeoutMs: number): Promise<void>;
  /** Release an armed or held move. Returns whether the move was still parked. Safe in finally. */
  releaseMoveHold(stage: MoveHoldStage): boolean;
  /**
   * Android only; the next copy or move between picked-folder entries checks for hazards without
   * asking the provider whether one document lies inside another (`isChildDocument`), as on
   * Android 6–9 (API 23–28), where that call does not exist. Claimed by the next such check.
   */
  skipNextChildDocumentCheck(): void;
  /** Android only; clear an unclaimed skip of the provider's child-document check. Safe in finally. */
  resetChildDocumentCheck(): void;
  /**
   * Park the next request after its first step, or before commit when it has no chunks; timeout
   * rejects ioError. A move that turns out to be one rename claims the hold without parking.
   */
  holdNextRequest(timeoutMs: number): void;
  /** Await arrival without occupying a file worker. */
  awaitRequestHold(timeoutMs: number): Promise<void>;
  /** Release an armed or held request. Safe in finally. */
  releaseRequestHold(): void;
  /** Park the next publish after its first chunk; timeout starts at parking and rejects ioError. */
  holdNextPublish(timeoutMs: number): void;
  /** Resolve at the barrier; timeout rejects ioError, and no live hold rejects invalidArgument. */
  awaitPublishHold(timeoutMs: number): Promise<void>;
  /** Release an armed or held publish. Safe to call from finally. */
  releasePublishHold(): void;
}
