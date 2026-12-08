import { describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";

/** The provider `Sharing.share` hands out: `<package>.nitrofilemanager.sharing`. */
const AUTHORITY = "content://com.nitrofilemanagerexample.nitrofilemanager.sharing";

/**
 * A well-formed attachment URI whose batch no longer exists, as after the 24-hour cleanup
 * or a cache clear. A receiving app may still hold it, such as an unsent draft.
 */
const GONE = `${AUTHORITY}/sharing/00000000-0000-4000-8000-000000000017/0/report.txt`;

/**
 * The sharing provider serves other apps through `ContentResolver`. A missing attachment
 * must reach them as `FileNotFoundException`, the failure a provider may hand another app
 * over Binder. In this process any exception would arrive, so the test checks for the
 * provider's own "gone" answer, not only the `notFound` code.
 */
describe("Sharing provider (Android)", () => {
  it("answers an attachment whose batch is gone with FileNotFoundException", async () => {
    let caught: unknown;

    try {
      await FileSystem.file(GONE).text();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(FileSystemError);

    if (!(caught instanceof FileSystemError)) {
      return;
    }

    expect(caught.code).toBe("notFound");
    expect(caught.message).toContain("The share attachment is gone");
  });
});
