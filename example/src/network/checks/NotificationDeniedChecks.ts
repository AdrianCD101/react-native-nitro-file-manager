import { PermissionsAndroid, Platform } from "react-native";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

/**
 * The AN-3 fixture: a short body from the Android runner's local fixture server
 * (example/harness-server.mjs). The Argent test starts the server and denies the notification
 * permission before it opens the app.
 */
export const notificationDeniedFixture = {
  id: "an3-download",
  name: "an3-download.bin",
  size: 2 * 1024 * 1024,
  /** Milliseconds per 64 KiB: well under a second for the whole body. */
  slowMs: 10,
} as const;

const ANDROID = Platform.OS === "android";

const URL = `http://10.0.2.2:8766/fixture/${notificationDeniedFixture.size}?slow=${notificationDeniedFixture.slowMs}`;

const POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

function requireCheck(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`AN-3: ${message}`);
  }
}

function folder() {
  return FileSystem.directory(`${FileSystem.documentDirectory}an3-qa/`);
}

function destination(): File {
  return FileSystem.file(`${folder().uri}${notificationDeniedFixture.name}`);
}

/** Whether the app may post notifications. The app never asks: the run needs it denied. */
function notificationsAllowed(): Promise<boolean> {
  return PermissionsAndroid.check(POST_NOTIFICATIONS);
}

/** The record the library holds for the fixture's id, by state, or `none`. */
async function recordState(): Promise<string> {
  const records = await Network.pendingBackgroundDownloads();

  return records.find((record) => record.id === notificationDeniedFixture.id)?.state ?? "none";
}

/** Ends whatever the library still holds under the fixture's id. */
async function forgetRecord(): Promise<void> {
  const controller = new AbortController();
  controller.abort();

  try {
    await Network.attachBackgroundDownload(notificationDeniedFixture.id, {
      signal: controller.signal,
    });
  } catch {
    // Nothing was held, or the download was cancelled or had failed: all leave no record.
  }
}

/**
 * AN-3 QA driver: a background download runs to its end while the app may not post
 * notifications. Google's documentation does not say whether a user-initiated data transfer
 * job runs without that permission, so only the real OS can settle it.
 */
export class NotificationDeniedChecks {
  details: Array<string> = [];

  /** Creates the fixture folder and reports the permission the run starts with. */
  async prepare(): Promise<string> {
    if (!ANDROID) {
      return "an3 ready: Android only";
    }

    const root = folder();

    if (!root.exists) {
      root.create({ intermediates: true });
    }

    return (await notificationsAllowed())
      ? "an3 ready: notifications allowed"
      : "an3 ready: notifications denied";
  }

  /** Downloads the fixture to its end with the permission denied before and after. */
  async download(): Promise<string> {
    requireCheck(ANDROID, "AN-3 runs on Android only.");
    requireCheck(Network.supportsBackgroundDownloads, "This device has no background downloads.");
    requireCheck(!(await notificationsAllowed()), "Deny POST_NOTIFICATIONS before the run.");
    await this.removeRun();

    const file = await Network.backgroundDownload(URL, destination(), {
      id: notificationDeniedFixture.id,
    });

    const record = await recordState();
    const allowedAfter = await notificationsAllowed();

    this.details = [`an3 file size: ${file.size ?? "missing"}`, `an3 record: ${record}`];

    requireCheck(file.uri === destination().uri, "The download resolved with another file.");
    requireCheck(file.size === notificationDeniedFixture.size, "The file is not complete.");
    requireCheck(record === "none", "The record outlived its delivery.");
    requireCheck(!allowedAfter, "The permission was granted during the run.");

    return "an3 download: ok";
  }

  /** Removes everything the run left, for an immediate repeat. */
  async cleanup(): Promise<string> {
    await this.removeRun();
    this.details = [];

    return "an3 cleanup: ok";
  }

  private async removeRun(): Promise<void> {
    if (!ANDROID) {
      return;
    }

    await forgetRecord();
    await destination().remove({ idempotent: true });
  }
}
