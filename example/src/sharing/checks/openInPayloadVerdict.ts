import type { SharePresentation } from "../../../../test-hooks/testing";

export type ExpectedOpenInPayload = {
  name: string;
  declaredType: string;
  intentAction: string | undefined;
  intentType: string | undefined;
};

/** Judge the OS payload against the owned fixture, never against another native output. */
export function openInPayloadVerdict(
  presentation: SharePresentation | undefined,
  expected: ExpectedOpenInPayload,
): string {
  if (presentation === undefined) {
    return "fail: missing presentation";
  }

  const failed: Array<string> = [];

  if (presentation.kind !== "open") {
    failed.push("kind");
  }

  if (presentation.items.length !== 1) {
    failed.push("item count");
  }

  if (presentation.activityItemCount !== 1) {
    failed.push("activity item count");
  }

  if (presentation.items[0]?.name !== expected.name) {
    failed.push("item name");
  }

  if (presentation.items[0]?.mimeType !== expected.declaredType) {
    failed.push("item type");
  }

  if (presentation.intentAction !== expected.intentAction) {
    failed.push("intent action");
  }

  if (presentation.intentType !== expected.intentType) {
    failed.push("intent type");
  }

  if (presentation.text !== undefined) {
    failed.push("text");
  }

  if (presentation.subject !== undefined) {
    failed.push("subject");
  }

  if (presentation.subjectWrapped) {
    failed.push("subject wrapper");
  }

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}
