import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";
import { externalProvider as provider, hashOf } from "../../picker/checks/externalProvider";
import { openInCallbackVerdict } from "./openInCallbackVerdict";
import { OPEN_VIEWER_FIXTURES } from "./SharingOpenViewerChecks";

// AS-18 external source, opened in Preview with the picked access held across the handoff.
// Android has no open-in delegate, so the callback verdict is iOS only.

const ANDROID = Platform.OS === "android";

// Android releases the gate only once the host regains focus.
const RELEASE_TIMEOUT_MS = 5000;

const SUBFOLDER = "nfm-as18-ext";

const NAME = "nfm-as18-external.png";

const RECEIVED = /^nfm-as18-external(-\d+)?\.png$/;

// The shared blue PNG: printf '%s' <base64> | base64 -d | shasum -a 256
const PNG_SHA256 = "c8c1b59060f01e41800153c097a7d3984f4b031214cbc7ccdf8e9d3bd56cf637";

export type Check = { label: string; value: string; ok?: boolean };

export type OpenExternalRecord = { name: string; checks: Array<Check>; summary: string };

type Displayable = string | number | boolean | bigint | symbol | null | undefined;

function check(label: string, value: Displayable, ok?: boolean): Check {
  return { label, value: String(value), ok };
}

function equals(label: string, actual: Displayable, expected: Displayable): Check {
  return { label, value: String(actual), ok: actual === expected };
}

function describeError(cause: unknown): string {
  if (cause instanceof FileSystemError) {
    return `${cause.code}: ${cause.message}`;
  }

  return messageOf(cause);
}

// Window focus follows `AppState` `active` by a frame or two on the Pixel_10.
const FOCUS_SETTLE_MS = 750;

// Android: a DocumentsUI result reaches JS before the host is resumed and focused, and
// `Sharing.openWith` rejects `notForeground` until then.
async function hostInForeground(): Promise<void> {
  if (AppState.currentState !== "active") {
    await new Promise<void>((resolve) => {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active") {
          return;
        }

        subscription.remove();
        resolve();
      });
    });
  }

  await wait(FOCUS_SETTLE_MS);
}

async function presentationStillHeld(): Promise<boolean> {
  const deadline = Date.now() + RELEASE_TIMEOUT_MS;

  while (await PickerTestHooks.hasPresentation()) {
    if (Date.now() >= deadline) {
      return true;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  }

  return false;
}

async function removeReceived(directory: Directory): Promise<number> {
  if (!directory.exists) {
    return 0;
  }

  let removed = 0;

  for (const entry of await directory.list()) {
    if (!entry.isDirectory && RECEIVED.test(entry.basename)) {
      await entry.remove();
      removed += 1;
    }
  }

  return removed;
}

export class SharingOpenExternalChecks {
  records: Array<OpenExternalRecord> = [];

  private folder: Directory | undefined;

  private picked: File | undefined;

  private expectedOutcome: "handed-off" | "dismissed" = "handed-off";

  private push(name: string, checks: Array<Check>): string {
    const failed = checks.flatMap((row) => (row.ok === false ? [row.label] : []));
    const summary = failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
    this.records = [
      ...this.records.filter((record) => record.name !== name),
      { name, checks, summary },
    ];

    return `${name} ${summary}`;
  }

  private fail(name: string, cause: unknown): string {
    const message = describeError(cause);

    return `${this.push(name, [check("error", message, false)])} (${message})`;
  }

  private subfolder(): Directory {
    if (this.folder === undefined) {
      throw new Error("Pick the Preview folder first.");
    }

    return provider.childDirectory(this.folder, SUBFOLDER);
  }

  private startDirectory(): Directory {
    return FileSystem.directory(`${FileSystem.documentDirectory}as18-ext-start/`);
  }

  async prepare(): Promise<string> {
    const start = this.startDirectory();

    if (!start.exists) {
      start.create({ intermediates: true });
    }

    const marker = FileSystem.file(`${start.uri}as18-ext-start.txt`);

    if (!marker.exists) {
      await marker.writeText("AS-18 external start folder\n");
    }

    return `open-ext ready: ${String(start.exists && marker.exists)}`;
  }

  async pickFolder(): Promise<string> {
    const name = "folder";

    try {
      this.records = [];
      const folder = await Picker.pickDirectory({ initialDirectory: this.startDirectory() });

      if (folder === undefined) {
        throw new Error("Chooser dismissed; open the Preview folder.");
      }

      this.folder = folder;
      const preview = await provider.isProviderFolder(folder);
      const leftover = await provider.removeOwnedChild(folder, SUBFOLDER);

      const staleReceived =
        (await removeReceived(folder)) +
        (await removeReceived(provider.childDirectory(folder, "Inbox")).catch(() => 0));

      const sub = folder.createDirectory(SUBFOLDER);
      const png = sub.createFile(NAME);
      await png.writeBase64(OPEN_VIEWER_FIXTURES.png.base64);

      return this.push(name, [
        equals("outside sandbox", provider.isExternal(folder.uri), true),
        equals("preview folder", preview, true),
        equals("owned png size", png.size, OPEN_VIEWER_FIXTURES.png.size),
        equals("owned png sha256", await hashOf(png), PNG_SHA256),
        check("leftover subfolder removed", leftover),
        check("stale received copies removed", staleReceived),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  // The picked `File` is held across the whole handoff.
  async pickAndOpen(): Promise<string> {
    const name = "open";

    try {
      const sub = this.subfolder();

      const file = await Picker.pickFile({
        initialDirectory: sub,
        mode: "open",
        types: ["image/png"],
      });

      if (file === undefined) {
        throw new Error(`Chooser dismissed; select ${NAME}.`);
      }

      this.picked = file;
      const pickedHash = await hashOf(file);

      if (ANDROID) {
        await hostInForeground();
      }

      SharingTestHooks.clearOpenInCallbacks();
      let settlements = 0;
      let outcome = "not settled";
      let activity = "none";

      try {
        const result = await Sharing.openWith(file);
        settlements += 1;
        outcome = result.outcome;
        activity = result.activity ?? "none";
      } catch (error) {
        settlements += 1;
        outcome = `rejected: ${describeError(error)}`;
      }

      const independent = provider.childFile(sub, NAME);

      return this.push(name, [
        ANDROID
          ? equals(
              "picked from the subfolder",
              provider.sameEntry(file.uri, provider.childUri(sub, NAME, false)),
              true,
            )
          : equals("picked from the subfolder", file.uri, `${sub.uri}${NAME}`),
        ...(ANDROID ? [check("picked uri", file.uri)] : []),
        equals("picked outside sandbox", provider.isExternal(file.uri), true),
        equals("picked sha256", pickedHash, PNG_SHA256),
        equals("outcome", outcome, this.expectedOutcome),
        equals("settlements", settlements, 1),
        equals("activity recorded", activity !== "none", true),
        check("activity", activity),
        equals("original intact", independent.size === OPEN_VIEWER_FIXTURES.png.size, true),
        equals("original sha256 unchanged", await hashOf(independent), PNG_SHA256),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  // The handoff's lease must not end the pick's own access.
  async checkAfterReturn(): Promise<string> {
    const name = "after-return";

    try {
      const picked = this.picked;

      if (picked === undefined) {
        throw new Error("Pick and open first.");
      }

      const verdict = ANDROID
        ? undefined
        : openInCallbackVerdict(SharingTestHooks.openInCallbacks(), this.expectedOutcome);

      const held = ANDROID
        ? await presentationStillHeld()
        : await PickerTestHooks.hasPresentation();

      const readAgain = await hashOf(picked);
      const handle = picked.open("read");
      const handleBytes = handle.readBytes(8).byteLength;
      handle.close();

      return this.push(name, [
        ...(verdict === undefined
          ? [check("callbacks", "none on Android (no open-in delegate)")]
          : [
              equals("callbacks", verdict.summary, "ok"),
              check("callback sequence", verdict.sequence),
            ]),
        equals("open-in sessions live", SharingTestHooks.openInSessionsLive, 0),
        equals("open-in access leases", SharingTestHooks.openInAccessLeases, 0),
        equals("presentation held", held, false),
        equals("picked file still reads", readAgain, PNG_SHA256),
        equals("picked file handle reads", handleBytes, 8),
        equals("picked file still outside sandbox", provider.isExternal(picked.uri), true),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  // Preview keeps a copy of what it receives; only those copies and the subfolder go.
  async cleanup(): Promise<string> {
    const name = "cleanup";

    try {
      const folder = this.folder;

      if (folder === undefined) {
        throw new Error("Pick the Preview folder first.");
      }

      this.picked = undefined;
      await provider.removeOwnedChild(folder, SUBFOLDER);

      const received =
        (await removeReceived(folder)) +
        (await removeReceived(provider.childDirectory(folder, "Inbox")).catch(() => 0));

      const rows = await folder.listInfo();

      const receivedListed = ANDROID
        ? (await folder.list()).some((entry) => RECEIVED.test(entry.basename))
        : rows.some((row) => RECEIVED.test(row.uri.slice(folder.uri.length)));

      return this.push(name, [
        equals(
          "owned subfolder listed",
          provider.listsChildDirectory(rows, folder, SUBFOLDER),
          false,
        ),
        equals("received copy listed", receivedListed, false),
        check("received copies removed", received),
        equals("preview common.png intact", await provider.isProviderFolder(folder), true),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }
}
