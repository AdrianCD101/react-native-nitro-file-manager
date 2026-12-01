import { describe, expect, it } from "react-native-harness";
import { FileSystem, Sharing } from "react-native-nitro-file-manager";

import { rejection } from "../harnessSupport";
import { expectBalancedLifetime, setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

const FIXTURE = "harness-open-provider-roots";

/**
 * Android only: `Sharing.openWith` hands a `file://` file over through the FileProvider, which maps the
 * app's files, cache, external files and external cache directories (ADR-0039). A file in
 * `noBackupDirectory` has no URI there. Two tests, so the subject has its own file (ADR-0019).
 */
describe("Open with a file outside the FileProvider roots", () => {
  setupBalancedLifetimeCheck();

  it("rejects a missing no-backup file notFound before it looks for a root", async () => {
    const missing = FileSystem.file(`${FileSystem.noBackupDirectory}${FIXTURE}-missing.txt`);
    await missing.remove({ idempotent: true });

    expect((await rejection(Sharing.openWith(missing))).code).toBe("notFound");
  });

  it("rejects an existing no-backup file invalidArgument without presenting", async () => {
    const directory = FileSystem.directory(`${FileSystem.noBackupDirectory}${FIXTURE}/`);
    await directory.remove({ idempotent: true });
    directory.create();

    try {
      const file = directory.createFile("held.txt");
      await file.writeText("stays put");
      // No competing presentation, so an invalidArgument below is the provider's refusal.
      await expectBalancedLifetime();

      const error = await rejection(Sharing.openWith(file));
      expect(error.code).toBe("invalidArgument");
      // FileProvider's refusal names the file; the gate and host refusals do not.
      expect(error.message).toContain(`${FIXTURE}/held.txt`);
      expect(await file.text()).toBe("stays put");
    } finally {
      await directory.remove({ idempotent: true });
    }
  });
});
