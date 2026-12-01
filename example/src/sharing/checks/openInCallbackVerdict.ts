import type { OpenInCallback } from "../../../../test-hooks/testing";

/**
 * Driver-owned verdict for AS-18's iOS callback-order clause. Pure so it can be unit
 * tested: it takes the callbacks `SharingTestHooks.openInCallbacks()` recorded for one
 * `Sharing.openWith` call and the outcome that call was expected to settle with.
 *
 * A handoff must record exactly `will-begin-sending` (with an application) then
 * `did-dismiss` while sending, then `did-end-sending`, every one with the session still
 * retained. A dismissal must record exactly one `did-dismiss` with sending not begun.
 */
export type OpenInCallbackVerdict = {
  /** `ok`, or `fail: <field>, <field>` in a stable order. */
  summary: string;
  /** Human-readable arrival order, for the detail row and the report. */
  sequence: string;
};

function describeCallback(callback: OpenInCallback): string {
  switch (callback.callback) {
    case "will-begin-sending":
      return `will-begin-sending(${callback.application ?? "none"})`;
    case "did-dismiss":
      return `did-dismiss(sending=${String(callback.sending)})`;
    case "did-end-sending":
      return "did-end-sending";
    default: {
      const _exhaustiveCheck: never = callback.callback;

      return _exhaustiveCheck;
    }
  }
}

export function describeCallbacks(callbacks: Array<OpenInCallback>): string {
  if (callbacks.length === 0) {
    return "none";
  }

  return callbacks.map(describeCallback).join(" > ");
}

export function openInCallbackVerdict(
  callbacks: Array<OpenInCallback>,
  expectedOutcome: "handed-off" | "dismissed",
): OpenInCallbackVerdict {
  const failed: Array<string> = [];
  const kinds = callbacks.map((callback) => callback.callback);

  const expectedKinds =
    expectedOutcome === "handed-off"
      ? ["will-begin-sending", "did-dismiss", "did-end-sending"]
      : ["did-dismiss"];

  if (kinds.length !== expectedKinds.length) {
    failed.push("count");
  } else if (kinds.some((kind, index) => kind !== expectedKinds[index])) {
    failed.push("order");
  }

  const tokens = new Set(callbacks.map((callback) => callback.token));

  if (callbacks.length > 0 && tokens.size !== 1) {
    failed.push("token");
  }

  if (expectedOutcome === "handed-off") {
    const begin = callbacks.find((callback) => callback.callback === "will-begin-sending");

    if (begin === undefined || begin.application === undefined || begin.application === "") {
      failed.push("application");
    }
  }

  const dismiss = callbacks.find((callback) => callback.callback === "did-dismiss");
  const dismissedWhileSending = dismiss?.sending ?? false;

  if (dismissedWhileSending !== (expectedOutcome === "handed-off")) {
    failed.push("sending");
  }

  if (callbacks.some((callback) => !callback.retained)) {
    failed.push("retained");
  }

  return {
    summary: failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`,
    sequence: describeCallbacks(callbacks),
  };
}
