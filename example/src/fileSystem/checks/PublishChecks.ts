import { Platform } from "react-native";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

export const publishFixture = {
  name: "nitro-publish-qa.txt",
  text: "A file published without a chooser.\n",
} as const;

/** Publish result: the copy, or the API 28 refusal. */
export type PublishVerdict =
  | { status: "published"; name: string; uri: string }
  | { status: "refused"; code: "permissionDenied" };

/** Owns the source, receipt, returned copy and active request for one driver mount. */
export class PublishChecks {
  private readonly root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}publish-qa/`);
  private readonly receipt = FileSystem.createFile(`${this.root.uri}receipt.txt`);
  private readonly source = FileSystem.createFile(`${this.root.uri}source.txt`);
  private readonly controller = new AbortController();
  private output: File | undefined;
  private pending: Promise<PublishVerdict> | undefined;

  async prepare(): Promise<void> {
    if (!this.root.exists) {
      this.root.create();
    }

    // Restore the baseline after a process restart as well as an ordinary unmount.
    if (this.receipt.exists) {
      const uri = await this.receipt.text();
      await FileSystem.createFile(uri).remove({ idempotent: true });
      await this.receipt.remove();
    }

    await this.source.writeText(publishFixture.text);
  }

  publish(): Promise<PublishVerdict> {
    if (this.pending !== undefined) {
      return this.pending;
    }

    this.pending = this.copy();

    return this.pending;
  }

  private async copy(): Promise<PublishVerdict> {
    const supported = Platform.OS !== "android" || Platform.Version >= 29;

    try {
      const output = await FileSystem.publish(this.source, {
        name: publishFixture.name,
        signal: this.controller.signal,
      });

      this.output = output;
      await this.receipt.writeText(output.uri);

      if (!supported) {
        throw new Error("API 28 unexpectedly published a file.");
      }

      if (
        output.basename !== publishFixture.name ||
        (await output.text()) !== publishFixture.text
      ) {
        throw new Error("The published name or contents differ from the fixture.");
      }

      if ((await this.source.text()) !== publishFixture.text) {
        throw new Error("The source changed.");
      }

      return { status: "published", name: output.basename, uri: output.uri };
    } catch (error) {
      if (!supported && error instanceof FileSystemError && error.code === "permissionDenied") {
        if ((await this.source.text()) !== publishFixture.text) {
          throw new Error("The source changed.", { cause: error });
        }

        return { status: "refused", code: "permissionDenied" };
      }

      throw error;
    }
  }

  async cleanup(): Promise<void> {
    this.controller.abort();

    try {
      await this.pending;
    } catch {
      /* The request still owns and removes its partial copy. */
    }

    await this.output?.remove({ idempotent: true });
    await this.root.remove({ idempotent: true });
  }
}
