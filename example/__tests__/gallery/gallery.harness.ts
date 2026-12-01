import { Platform } from "react-native";
import { describe, expect, it } from "react-native-harness";
import { FileSystem, Gallery } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

describe("Gallery source validation before authorization", () => {
  const root = setupCacheRoot("harness-gallery-refusals");

  it("reports saving as supported on iOS and on Android API 29 and later", () => {
    expect(Gallery.supportsSave).toBe(Platform.OS === "ios" || Number(Platform.Version) >= 29);
  });

  it("rejects missing media before permission checks", async () => {
    await expect(
      Gallery.save(FileSystem.createFile(`${root.uri}missing.png`)),
    ).rejects.toMatchObject({ code: "notFound" });
  });

  it("rejects non-media and unknown MIME without modifying sources", async () => {
    for (const name of ["notes.txt", "unknown"]) {
      const file = root.createFile(name);
      await file.writeText("not media");
      await expect(Gallery.save(file)).rejects.toMatchObject({ code: "invalidArgument" });
      expect(await file.text()).toBe("not media");
    }
  });

  it("rejects a File location replaced by a directory as invalidArgument", async () => {
    const file = root.createFile("replaced.png");
    await file.writeText("original");
    await file.remove();
    FileSystem.createDirectory(file.uri).create();
    await expect(Gallery.save(file)).rejects.toMatchObject({ code: "invalidArgument" });
  });
});
