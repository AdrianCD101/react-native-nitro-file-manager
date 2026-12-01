import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/** AS-14 / SH13 iOS driver. The native background seam is armed before Home is pressed. */

const HOLD_TIMEOUT_MS = 30_000;

const QUIET_WINDOW_MS = 1000;

const NO_FOREGROUND_CODE = "invalidArgument";

const NO_FOREGROUND_MESSAGE = "The app must be in the foreground; wait for AppState 'active'";

type BackgroundPhase = "idle" | "arming" | "armed" | "inspecting" | "inspected" | "failed";

type RetryPhase = "idle" | "presenting" | "settled" | "failed";

export type BackgroundCheck = {
  phase: BackgroundPhase;
  holdState: string;
  backgroundArm: boolean;
  result: string;
  message: string;
  settlements: number;
  presentationAttempts: number;
  presentationAbsent: boolean;
  latePresentationAttempts: number;
  batchRemoved: boolean;
  gateFree: boolean;
};

export type RetryCheck = {
  phase: RetryPhase;
  result: string;
  settlements: number;
  presentationAttempts: number;
  gateFree: boolean;
  sourceIntact: boolean;
};

const freshBackground = (): BackgroundCheck => ({
  phase: "idle",
  holdState: "idle",
  backgroundArm: false,
  result: "pending",
  message: "",
  settlements: 0,
  presentationAttempts: 0,
  presentationAbsent: true,
  latePresentationAttempts: 0,
  batchRemoved: false,
  gateFree: false,
});

const freshRetry = (): RetryCheck => ({
  phase: "idle",
  result: "pending",
  settlements: 0,
  presentationAttempts: 0,
  gateFree: false,
  sourceIntact: false,
});

function errorCode(cause: unknown): string {
  if (cause instanceof FileSystemError) {
    return cause.code;
  }

  return messageOf(cause);
}

function describeResult(result: ShareResult): string {
  return result.outcome === "dismissed"
    ? "dismissed"
    : `handed-off:${result.activity ?? "unknown"}`;
}

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}share-background-driver/`);
}

function fixtureFile(): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}source.txt`);
}

async function batchesContain(id: string): Promise<boolean> {
  return (await SharingTestHooks.listBatches()).some((batch) => batch.id === id);
}

async function gateFree(): Promise<boolean> {
  try {
    return !(await PickerTestHooks.hasPresentation());
  } catch {
    return false;
  }
}

/** State outlives the screen so Home / launch-app can cross the native background boundary. */
export class SharingBackgroundChecks {
  private listeners = new Set<() => void>();
  private background = freshBackground();
  private retry = freshRetry();
  private backgroundId = "";
  private backgroundRequest: Promise<ShareResult> | undefined;
  private retryRequest: Promise<ShareResult> | undefined;
  private inspection: Promise<void> | undefined;
  private preparedText = "AS-14 background source 20261001\n";

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getBackground(): BackgroundCheck {
    return this.background;
  }

  getRetry(): RetryCheck {
    return this.retry;
  }

  latestLine(): string {
    if (this.retry.phase !== "idle") {
      return `background latest: retry ${summaryOfRetry(this.retry)}`;
    }

    return `background latest: background ${summaryOfBackground(this.background)}`;
  }

  summaryAll(running: boolean): string {
    if (running) {
      return "pending";
    }

    if (this.background.phase === "idle" || this.retry.phase === "idle") {
      return "none";
    }

    return summaryOfBackground(this.background) === "ok" && summaryOfRetry(this.retry) === "ok"
      ? "ok"
      : "fail";
  }

  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();

    if (!file.exists || (await file.text()) !== this.preparedText) {
      await file.writeText(this.preparedText);
    }

    return [
      `background fixture ready: ${String(file.exists)}`,
      `background fixture size: ${String(file.size)} type: ${file.type ?? "undefined"}`,
    ];
  }

  async reset(): Promise<void> {
    if (
      this.backgroundRequest !== undefined ||
      this.retryRequest !== undefined ||
      this.inspection !== undefined
    ) {
      return;
    }

    SharingTestHooks.reset();
    this.background = freshBackground();
    this.retry = freshRetry();
    this.backgroundId = "";
    this.backgroundRequest = undefined;
    this.retryRequest = undefined;
    await fixtureDirectory().remove({ idempotent: true });
    await this.prepare();
    this.emit();
  }

  private async settleBackground(request: Promise<ShareResult>): Promise<void> {
    try {
      const outcome = await request;
      this.background = {
        ...this.background,
        result: describeResult(outcome),
        message: "",
        settlements: this.background.settlements + 1,
      };
    } catch (error) {
      this.background = {
        ...this.background,
        result: errorCode(error),
        message: messageOf(error),
        settlements: this.background.settlements + 1,
      };
    }

    this.emit();
    await this.inspectBackground();
  }

  /** Arms the hold and native release, then returns while the request is still held. */
  async startBackground(): Promise<void> {
    if (this.backgroundRequest !== undefined || this.inspection !== undefined) {
      return;
    }

    this.background = freshBackground();
    this.background.phase = "arming";
    this.retry = freshRetry();
    SharingTestHooks.reset();
    this.emit();

    try {
      SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT_MS);
      const request = Sharing.share(fixtureFile());
      this.backgroundRequest = request;
      const held = await SharingTestHooks.awaitHold(10_000);
      this.backgroundId = held.batchId ?? "";
      SharingTestHooks.releaseHoldOnBackground();
      this.background = {
        ...this.background,
        phase: "armed",
        holdState: held.state,
        backgroundArm: SharingTestHooks.releaseOnBackgroundArmed,
      };
      this.emit();
      void this.settleBackground(request).catch((cause: unknown) => {
        this.failBackground(cause);
      });
    } catch (error) {
      this.background = {
        ...this.background,
        phase: "failed",
        result: errorCode(error),
        message: messageOf(error),
      };
      this.backgroundRequest = undefined;
      SharingTestHooks.releaseHold();
      this.emit();
    }
  }

  /** Reads the verdict after launch-app returns from Home; safe to press more than once. */
  async inspectBackground(): Promise<void> {
    if (this.inspection !== undefined) {
      return this.inspection;
    }

    this.inspection = this.inspectBackgroundAfterReturn(this.backgroundId)
      .catch((cause: unknown) => {
        this.failBackground(cause);
      })
      .finally(() => {
        this.inspection = undefined;
      });
    await this.inspection;
  }

  private async inspectBackgroundAfterReturn(id: string): Promise<void> {
    if (
      this.background.phase === "idle" ||
      (this.background.phase === "failed" && this.backgroundRequest === undefined)
    ) {
      return;
    }

    this.background = { ...this.background, phase: "inspecting" };
    this.emit();
    const deadline = Date.now() + 10_000;

    while (this.background.settlements === 0 && Date.now() < deadline) {
      await wait(100);
    }

    if (this.background.settlements === 0) {
      this.background = {
        ...this.background,
        phase: "failed",
        result: "pending",
        message: "Timed out waiting for the share settlement",
      };
      this.emit();

      return;
    }

    const attempts = SharingTestHooks.sharePresentationAttempts;
    const held = SharingTestHooks.holdStatus;
    const removed = id.length > 0 ? !(await batchesContain(id)) : false;

    const absent = !(await gateFree())
      ? false
      : SharingTestHooks.sharePresentationAttempts === 0 &&
        !(await PickerTestHooks.hasPresentation());

    this.background = {
      ...this.background,
      holdState: held.state,
      backgroundArm: SharingTestHooks.releaseOnBackgroundArmed,
      presentationAttempts: attempts,
      presentationAbsent: absent,
      batchRemoved: removed,
      gateFree: await gateFree(),
    };
    this.emit();

    await wait(QUIET_WINDOW_MS);
    const lateAttempts = Math.max(0, SharingTestHooks.sharePresentationAttempts - attempts);
    this.background = {
      ...this.background,
      phase: "inspected",
      latePresentationAttempts: lateAttempts,
      presentationAbsent: this.background.presentationAbsent && lateAttempts === 0,
    };
    this.backgroundRequest = undefined;
    this.emit();
  }

  /** Starts the real post-return share; the flow dismisses its iOS sheet. */
  startRetry(): void {
    if (
      this.retryRequest !== undefined ||
      this.inspection !== undefined ||
      this.background.phase !== "inspected" ||
      this.background.settlements !== 1 ||
      summaryOfBackground(this.background) !== "ok"
    ) {
      return;
    }

    SharingTestHooks.reset();
    this.retry = { ...freshRetry(), phase: "presenting" };
    this.emit();

    try {
      const request = Sharing.share(fixtureFile());
      this.retryRequest = request;
      void request.then(
        async (outcome) => this.settleRetry(describeResult(outcome)),
        async (cause: unknown) => this.settleRetry(errorCode(cause)),
      );
    } catch (error) {
      this.retry = {
        ...this.retry,
        phase: "failed",
        result: errorCode(error),
      };
      this.emit();
    }
  }

  private async settleRetry(result: string): Promise<void> {
    try {
      this.retry = {
        ...this.retry,
        phase: "settled",
        result,
        settlements: this.retry.settlements + 1,
        presentationAttempts: SharingTestHooks.sharePresentationAttempts,
        gateFree: await gateFree(),
        sourceIntact: fixtureFile().exists && (await fixtureFile().text()) === this.preparedText,
      };
    } catch (error) {
      this.retry = {
        ...this.retry,
        phase: "failed",
        result: "diagnosticError",
        settlements: this.retry.settlements + 1,
        gateFree: false,
        sourceIntact: false,
      };
      this.retry.result = `${this.retry.result}: ${messageOf(error)}`;
    } finally {
      this.retryRequest = undefined;
      this.emit();
    }
  }

  private failBackground(cause: unknown): void {
    this.background = {
      ...this.background,
      phase: "failed",
      result: "diagnosticError",
      message: messageOf(cause),
    };

    if (this.background.settlements === 1) {
      this.backgroundRequest = undefined;
    }

    this.emit();
  }

  async cleanup(): Promise<void> {
    if (this.backgroundRequest !== undefined || this.retryRequest !== undefined) {
      return;
    }

    SharingTestHooks.reset();
    await fixtureDirectory().remove({ idempotent: true });
    this.emit();
  }
}

export function summaryOfBackground(record: BackgroundCheck): string {
  if (
    record.phase === "idle" ||
    record.phase === "arming" ||
    record.phase === "armed" ||
    record.phase === "inspecting"
  ) {
    return "pending";
  }

  const failed = [
    record.holdState === "released" ? undefined : "native release",
    record.backgroundArm ? "background arm" : undefined,
    record.result === NO_FOREGROUND_CODE ? undefined : "code",
    record.message.includes(NO_FOREGROUND_MESSAGE) ? undefined : "message",
    record.settlements === 1 ? undefined : "settlements",
    record.presentationAttempts === 0 ? undefined : "presented over Home",
    record.presentationAbsent ? undefined : "presentation remained",
    record.latePresentationAttempts === 0 ? undefined : "late presentation",
    record.batchRemoved ? undefined : "batch",
    record.gateFree ? undefined : "gate",
  ].filter((field): field is string => field !== undefined);

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

export function summaryOfRetry(record: RetryCheck): string {
  if (record.phase === "idle" || record.phase === "presenting") {
    return "pending";
  }

  const failed = [
    record.result === "dismissed" ? undefined : "result",
    record.settlements === 1 ? undefined : "settlements",
    record.presentationAttempts === 1 ? undefined : "presentation",
    record.gateFree ? undefined : "gate",
    record.sourceIntact ? undefined : "source",
  ].filter((field): field is string => field !== undefined);

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

export const sharingBackgroundChecks = new SharingBackgroundChecks();
