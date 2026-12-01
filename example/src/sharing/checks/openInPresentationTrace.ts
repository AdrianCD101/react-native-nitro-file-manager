import { AppState } from "react-native";

import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";

export type OpenInTraceSample = {
  attempts: number;
  shareAttempts: number;
  operations: number;
  sessions: number;
  leases: number;
};

export type OpenInIdleSample = OpenInTraceSample & { gateHeld: boolean };

export type OpenInPresentationTrace = {
  before: OpenInIdleSample;
  presented: OpenInTraceSample | undefined;
  afterDismissal: OpenInIdleSample;
  afterReset: OpenInIdleSample;
};

function balanced(sample: OpenInIdleSample): boolean {
  return (
    sample.operations === 0 && sample.sessions === 0 && sample.leases === 0 && !sample.gateHeld
  );
}

/** SH10 expectations are constants, independent of the values returned by the native hooks. */
export function openInTraceVerdict(trace: OpenInPresentationTrace): string {
  const failed: Array<string> = [];

  if (openInBaselineVerdict(trace.before) !== "ok") {
    failed.push("baseline");
  }

  const presented = trace.presented;

  if (presented === undefined) {
    failed.push("pending presentation sample");
  } else {
    if (presented.attempts !== 1) {
      failed.push("presented attempts");
    }

    if (presented.shareAttempts !== 0) {
      failed.push("presented share attempts");
    }

    if (presented.operations !== 1 || presented.sessions !== 1 || presented.leases !== 1) {
      failed.push("presented lifetime");
    }
  }

  if (trace.afterDismissal.attempts !== 1) {
    failed.push("dismissed attempts");
  }

  if (trace.afterDismissal.shareAttempts !== 0) {
    failed.push("dismissed share attempts");
  }

  if (!balanced(trace.afterDismissal)) {
    failed.push("dismissed lifetime");
  }

  if (openInBaselineVerdict(trace.afterReset) !== "ok") {
    failed.push("reset");
  }

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

export function openInBaselineVerdict(sample: OpenInIdleSample): string {
  return sample.attempts === 0 && sample.shareAttempts === 0 && balanced(sample) ? "ok" : "fail";
}

function readSample(): OpenInTraceSample {
  return {
    attempts: SharingTestHooks.openInPresentationAttempts,
    shareAttempts: SharingTestHooks.sharePresentationAttempts,
    operations: SharingTestHooks.liveOperations,
    sessions: SharingTestHooks.openInSessionsLive,
    leases: SharingTestHooks.openInAccessLeases,
  };
}

export async function openInIdleSample(): Promise<OpenInIdleSample> {
  const gateHeld = await PickerTestHooks.hasPresentation();

  return { ...readSample(), gateHeld };
}

/** Observe release without resetting hooks or forcing the presentation gate free. */
export async function settledOpenInSample(): Promise<OpenInIdleSample> {
  const deadline = Date.now() + 5000;
  let current = await openInIdleSample();

  while (!balanced(current) && Date.now() < deadline) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 50);
    });
    current = await openInIdleSample();
  }

  return current;
}

type OpenInPresentationObserver = {
  stop: () => void;
  finish: () => Promise<OpenInPresentationTrace>;
};

/**
 * Install before calling Sharing.openWith; stop as soon as its promise settles. Android pauses
 * timers under its chooser but still delivers AppState changes, so capture on both signals.
 * A post-dismissal reading cannot satisfy the pending-presentation control.
 */
export function observeOpenInPresentation(before: OpenInIdleSample): OpenInPresentationObserver {
  let presented: OpenInTraceSample | undefined;
  let stopped = false;

  const capture = () => {
    if (stopped || presented !== undefined) {
      return;
    }

    const current = readSample();

    if (current.attempts > 0 && current.operations > 0) {
      presented = current;
    }
  };

  const subscription = AppState.addEventListener("change", capture);
  const timer = setInterval(capture, 50);

  const stop = () => {
    stopped = true;
    clearInterval(timer);
    subscription.remove();
  };

  return {
    stop,
    finish: async () => {
      stop();
      const afterDismissal = await settledOpenInSample();
      SharingTestHooks.reset();
      const afterReset = await openInIdleSample();

      return { before, presented, afterDismissal, afterReset };
    },
  };
}
