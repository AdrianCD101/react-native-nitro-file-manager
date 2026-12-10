import { Platform } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import type { SharePresentation } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";
import { openInCallbackVerdict } from "./openInCallbackVerdict";
import type { OpenInCallbackVerdict } from "./openInCallbackVerdict";
import { openInPayloadVerdict } from "./openInPayloadVerdict";
import {
  observeOpenInPresentation,
  openInIdleSample,
  settledOpenInSample,
} from "./openInPresentationTrace";
import type { OpenInIdleSample, OpenInPresentationTrace } from "./openInPresentationTrace";

// AS-18 open-with and AS-19 dismiss/reopen. The HTML fixture has several VIEW handlers, so only
// it shows a chooser to dismiss; the PDF and PNG auto-launch their single handler.

export type OpenViewerKind = "pdf" | "png" | "html";

export type PresentationRecheck = { entry: number; held: boolean; lifetime: OpenInIdleSample };

// iOS only (AS-18 callback order), read after the recipient returned.
export type CallbackRecord = {
  entry: number;
  request: string;
  expectedOutcome: "handed-off" | "dismissed";
  summary: string;
  sequence: string;
};

export type OpenViewerRecord = {
  kind: OpenViewerKind;
  entry: number;
  expectedOutcome?: "handed-off" | "dismissed";
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  activity: string;
  presentationHeld: boolean;
  originalIntact: boolean;
  originalHashUnchanged: boolean;
  contentUri: string;
  // Only on the dismissal action (SH10 positive control).
  trace?: OpenInPresentationTrace;
  presentation: SharePresentation | undefined;
};

const PDF_TEXT = [
  "%PDF-1.1",
  "1 0 obj",
  "<< /Type /Catalog /Pages 2 0 R >>",
  "endobj",
  "2 0 obj",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "endobj",
  "3 0 obj",
  "<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 300 144] /Contents 4 0 R >>",
  "endobj",
  "4 0 obj",
  "<< /Length 44 >>",
  "stream",
  "BT /F1 12 Tf 20 100 Td (AS-18 owned PDF) Tj ET",
  "endstream",
  "endobj",
  "trailer",
  "<< /Root 1 0 R >>",
  "%%EOF",
  "",
].join("\n");

// Preview requires a complete cross-reference table and font resource to render the page.
function previewPdf(): string {
  const page = "BT /F1 18 Tf 24 100 Td (AS-18 owned PDF) Tj ET\n";

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /MediaBox [0 0 300 144] /Contents 4 0 R >>",
    `<< /Length ${page.length} >>\nstream\n${page}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  let output = "%PDF-1.4\n";
  const offsets = [0];

  for (const [index, object] of objects.entries()) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }

  const xref = output.length;
  output += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;

  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }

  output += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return output;
}

const IOS_PDF_TEXT = previewPdf();

const HTML_TEXT =
  "<!doctype html><title>Open viewer</title><h1>AS-19 owned HTML chooser 20260922</h1>";

export const OPEN_VIEWER_FIXTURES = {
  // ASCII text sizes and decoded base64 length are checked against on-device File.size.
  pdf: {
    name: "open-viewer.pdf",
    mimeType: "application/pdf",
    typeIdentifier: "com.adobe.pdf",
    text: Platform.OS === "ios" ? IOS_PDF_TEXT : PDF_TEXT,
    size: Platform.OS === "ios" ? IOS_PDF_TEXT.length : 347,
  },
  png: {
    name: "open-viewer.png",
    mimeType: "image/png",
    typeIdentifier: "public.png",
    // Same deterministic 32x32 blue PNG used by the Gallery fixtures; no downloaded content.
    base64:
      "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAKklEQVR4nO3NQQ0AAAjEsCPBv2UwAb9OwFrJ5LN+vQMAAAAAAAAAAIDDFhnEAX2X/8JuAAAAAElFTkSuQmCC",
    size: 120,
  },
  html: {
    name: "open-viewer.html",
    mimeType: "text/html",
    typeIdentifier: "public.html",
    text: HTML_TEXT,
    size: 83,
  },
} as const;

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}open-viewer/`);
}

function contentUriOf(file: File): string {
  try {
    return file.contentUri();
  } catch (error) {
    return `unavailable: ${messageOf(error)}`;
  }
}

function fixtureFile(kind: OpenViewerKind): File {
  const fixture = OPEN_VIEWER_FIXTURES[kind];

  return FileSystem.file(`${fixtureDirectory().uri}${fixture.name}`);
}

// The screen serializes every action.
export class SharingOpenViewerChecks {
  baseline: OpenInIdleSample | undefined;
  private entries = new Map<OpenViewerKind, number>();
  private records: Array<OpenViewerRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];
  private callbackRecords: Array<CallbackRecord> = [];
  private preparedHashes = new Map<OpenViewerKind, string>();

  getRecords(): Array<OpenViewerRecord> {
    return this.records;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  getCallbackRecords(): Array<CallbackRecord> {
    return this.callbackRecords;
  }

  // `did-end-sending` arrives after `open` resolved, so this is a separate later action.
  checkCallbacks(): CallbackRecord {
    const latest = this.records[0];
    const expectedOutcome = latest?.expectedOutcome ?? "handed-off";
    let verdict: OpenInCallbackVerdict;

    try {
      verdict = openInCallbackVerdict(SharingTestHooks.openInCallbacks(), expectedOutcome);
    } catch (error) {
      verdict = {
        summary: "fail: unavailable",
        sequence: messageOf(error),
      };
    }

    const record: CallbackRecord = {
      entry: this.callbackRecords.length + 1,
      request: latest === undefined ? "none" : `${latest.kind}/${latest.entry}`,
      expectedOutcome,
      ...verdict,
    };

    this.callbackRecords = [record, ...this.callbackRecords];

    return record;
  }

  // `open` resolves while the recipient is still in front (AS-12), so only this later reading
  // proves the presentation slot was released.
  async recheckPresentation(): Promise<PresentationRecheck> {
    const lifetime = await settledOpenInSample();
    const recheck = { entry: this.rechecks.length + 1, held: lifetime.gateHeld, lifetime };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  async prepare(): Promise<Array<string>> {
    this.entries.clear();
    this.records = [];
    this.rechecks = [];
    this.callbackRecords = [];
    SharingTestHooks.reset();
    this.baseline = await openInIdleSample();
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const pdf = FileSystem.file(`${directory.uri}${OPEN_VIEWER_FIXTURES.pdf.name}`);
    await pdf.writeText(OPEN_VIEWER_FIXTURES.pdf.text);
    const png = FileSystem.file(`${directory.uri}${OPEN_VIEWER_FIXTURES.png.name}`);
    await png.writeBase64(OPEN_VIEWER_FIXTURES.png.base64);
    const html = FileSystem.file(`${directory.uri}${OPEN_VIEWER_FIXTURES.html.name}`);
    await html.writeText(OPEN_VIEWER_FIXTURES.html.text);

    const pdfOk = pdf.exists && pdf.size === OPEN_VIEWER_FIXTURES.pdf.size;
    const pngOk = png.exists && png.size === OPEN_VIEWER_FIXTURES.png.size;
    const htmlOk = html.exists && html.size === OPEN_VIEWER_FIXTURES.html.size;

    this.preparedHashes.set("pdf", await pdf.hash("sha256"));
    this.preparedHashes.set("png", await png.hash("sha256"));
    this.preparedHashes.set("html", await html.hash("sha256"));

    return [
      `open-viewer fixtures ready: ${String(pdfOk && pngOk && htmlOk)}`,
      `pdf size: ${String(pdf.size)} type: ${pdf.type ?? "undefined"}`,
      `png size: ${String(png.size)} type: ${png.type ?? "undefined"}`,
      `html size: ${String(html.size)} type: ${html.type ?? "undefined"}`,
      contentUriOf(pdf),
    ];
  }

  async run(
    kind: OpenViewerKind,
    expectedOutcome?: "handed-off" | "dismissed",
  ): Promise<OpenViewerRecord> {
    const entry = (this.entries.get(kind) ?? 0) + 1;
    this.entries.set(kind, entry);

    const file = fixtureFile(kind);
    const expectedSize = OPEN_VIEWER_FIXTURES[kind].size;

    let settlements = 0;
    let result = "not settled";
    let errorCode = "none";
    let activity = "none";

    const observer =
      expectedOutcome === "dismissed"
        ? observeOpenInPresentation(await openInIdleSample())
        : undefined;

    // Each request starts a fresh callback log, so `checkCallbacks` reads only its own.
    try {
      SharingTestHooks.clearOpenInCallbacks();
    } catch {
      // Android has no open-in delegate; the hook is a no-op there.
    }

    try {
      const outcome = await Sharing.openWith(file);
      settlements += 1;
      result = outcome.outcome;
      activity = outcome.activity ?? "none";
    } catch (error) {
      settlements += 1;
      errorCode = error instanceof FileSystemError ? error.code : messageOf(error);
      result = `rejected: ${errorCode}`;
    } finally {
      observer?.stop();
    }

    // finish() resets lastSharePresentation along with the SH10 counter. Save this request first.
    const presentation = SharingTestHooks.lastSharePresentation;
    const trace = await observer?.finish();

    let presentationHeld: boolean;

    try {
      presentationHeld = await PickerTestHooks.hasPresentation();
    } catch {
      presentationHeld = true;
    }

    const originalIntact = file.exists && file.size === expectedSize;
    const preparedHash = this.preparedHashes.get(kind);
    const currentHash = originalIntact ? await file.hash("sha256") : undefined;

    const record: OpenViewerRecord = {
      kind,
      entry,
      expectedOutcome,
      result,
      settlements,
      errorCode,
      activity,
      presentationHeld,
      originalIntact,
      originalHashUnchanged:
        preparedHash !== undefined && currentHash !== undefined && preparedHash === currentHash,
      contentUri: contentUriOf(file),
      trace,
      presentation,
    };

    this.records = [record, ...this.records.filter((r) => !(r.kind === kind && r.entry === entry))];

    return record;
  }

  async cleanup(): Promise<Array<string>> {
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });
    this.preparedHashes.clear();

    return [`open-viewer cleanup done: ${String(!directory.exists)}`];
  }
}

// The driver, rather than the flow, owns the field-by-field verdict.
export function openViewerPayloadVerdict(record: OpenViewerRecord): string {
  const fixture = OPEN_VIEWER_FIXTURES[record.kind];
  const android = Platform.OS === "android";

  return openInPayloadVerdict(record.presentation, {
    name: fixture.name,
    declaredType: android ? fixture.mimeType : fixture.typeIdentifier,
    intentAction: android ? "android.intent.action.VIEW" : undefined,
    intentType: android ? fixture.mimeType : undefined,
  });
}

// Includes the native payload, so the existing request-summary flow gates cover every field.
export function openViewerVerdict(record: OpenViewerRecord): string {
  const failed: Array<string> = [];

  if (record.result !== record.expectedOutcome) {
    failed.push("outcome");
  }

  if (record.settlements !== 1) {
    failed.push("settlements");
  }

  if (record.errorCode !== "none") {
    failed.push("error");
  }

  if (record.expectedOutcome === "dismissed" && record.activity !== "none") {
    failed.push("dismissal activity");
  }

  if (record.expectedOutcome === "handed-off" && record.activity === "none") {
    failed.push("handoff activity");
  }

  // Preserve AS-19 Android's exact component check when replacing its detail-row waits.
  if (
    Platform.OS === "android" &&
    record.kind === "html" &&
    record.expectedOutcome === "handed-off" &&
    record.activity !== "com.android.htmlviewer/.HTMLViewerActivity"
  ) {
    failed.push("viewer component");
  }

  if (record.expectedOutcome === "dismissed" && record.presentationHeld) {
    failed.push("presentation");
  }

  if (!record.originalIntact) {
    failed.push("original");
  }

  if (!record.originalHashUnchanged) {
    failed.push("hash");
  }

  if (openViewerPayloadVerdict(record) !== "ok") {
    failed.push("payload");
  }

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

export const openViewerChecks = new SharingOpenViewerChecks();
