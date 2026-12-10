import { describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";

const AUTHORITY = "content://com.nitrofilemanagerexample.nitrofilemanager.sharing";

// A batch gone after the 24-hour cleanup, whose URI a receiving app may still hold.
const GONE = `${AUTHORITY}/sharing/00000000-0000-4000-8000-000000000017/0/report.txt`;

// A missing attachment must reach other apps as FileNotFoundException over Binder. In-process
// any exception would arrive, so the test checks the provider's own answer, not just `notFound`.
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
