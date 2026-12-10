import { FileSystemError } from "../errors/FileSystemError";
import type { BackgroundTransferAndroidOptions } from "../types/BackgroundTransferAndroidOptions";

type NotificationFields = {
  androidNotificationTitle?: string;
  androidNotificationDescription?: string;
};

/** Validated on both platforms (ADR-0029) before any native work. */
export function notificationFieldsOf(
  android: BackgroundTransferAndroidOptions | undefined,
): NotificationFields {
  const notification = android?.notification;

  return {
    androidNotificationTitle: checkedNotificationText(notification?.title, "title"),
    androidNotificationDescription: checkedNotificationText(
      notification?.description,
      "description",
    ),
  };
}

function checkedNotificationText(text: string | undefined, field: string): string | undefined {
  if (text === undefined) {
    return undefined;
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Network parses untyped caller input here, its one boundary
  if (typeof text !== "string" || text.trim().length === 0 || text.includes("\0")) {
    throw new FileSystemError(
      "invalidArgument",
      `android.notification.${field} must be a string that is not blank and has no NUL character`,
    );
  }

  return text;
}
