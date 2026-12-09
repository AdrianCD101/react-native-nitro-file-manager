import { FileSystemError } from "../errors/FileSystemError";
import type { BackgroundTransferAndroidOptions } from "../types/BackgroundTransferAndroidOptions";

/** The native request fields for a background transfer's Android notification words. */
type NotificationFields = {
  androidNotificationTitle?: string;
  androidNotificationDescription?: string;
};

/**
 * Validates `android.notification` on both platforms (ADR-0029) before any native work, and
 * returns its words as the native request fields. Absent words stay absent.
 */
export function notificationFieldsOf(
  android: BackgroundTransferAndroidOptions | undefined,
): NotificationFields {
  const notification = android?.notification;

  return {
    androidNotificationTitle: checkedWords(notification?.title, "title"),
    androidNotificationDescription: checkedWords(notification?.description, "description"),
  };
}

function checkedWords(words: string | undefined, field: string): string | undefined {
  if (words === undefined) {
    return undefined;
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Network parses untyped caller input here, its one boundary
  if (typeof words !== "string" || words.trim().length === 0 || words.includes("\0")) {
    throw new FileSystemError(
      "invalidArgument",
      `android.notification.${field} must be a string that is not blank and has no NUL character`,
    );
  }

  return words;
}
