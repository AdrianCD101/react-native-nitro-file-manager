import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// SHA-256 values computed independently with node:crypto over these exact UTF-8 bytes.
const fixtures = {
  first: {
    path: "first/report.txt",
    name: "report.txt",
    text: "First report fixture\n",
    hash: "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867",
  },
  second: {
    path: "second/report.txt",
    name: "report.txt",
    text: "Second report fixture, different bytes\n",
    hash: "b0fe279f9de3edbccaae8c3e60b3f6a45a80a04125aa4478015adad7d9e8e7b2",
  },
  a: {
    path: "multi/a.txt",
    name: "a.txt",
    text: "a\n",
    hash: "87428fc522803d31065e7bce3cf03fe475096631e5e07bbd7a0fde60c4cf25c7",
  },
  b: {
    path: "multi/b.txt",
    name: "b.txt",
    text: "b\n",
    hash: "0263829989b6fd954f72baaf2fc64bc2e2f01d692d4de72986ea808f6e99813f",
  },
};

type Fixture = (typeof fixtures)[keyof typeof fixtures];

type Copy = { file: File; fixture: Fixture };

type Pick = <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>;

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Check failed: ${message}`);
  }
}

/** Example-only driver. The surrounding PickerSection serializes every action. */
export class PickerCopyChecks {
  private root: Directory | undefined;
  private ready = false;
  private copies: Array<Copy> = [];
  // Include unsuccessful selections too, so cleanup can remove their cache copies.
  private ownedCopies = new Map<string, File>();
  private multiRuns = 0;
  private reportRuns = 0;
  private mutationStarted = false;

  async prepare(): Promise<Array<string>> {
    check(this.root === undefined, "Clean up AP-3/4 before preparing another session.");

    const root = FileSystem.createDirectory(
      `${FileSystem.documentDirectory}ap34-${Date.now()}-${Math.random().toString(36).slice(2)}/`,
    );

    root.create();
    this.root = root;

    for (const name of ["first", "second", "multi"]) {
      root.createDirectory(name);
    }

    for (const fixture of Object.values(fixtures)) {
      const file = this.source(fixture);
      await file.writeText(fixture.text);
      await this.verifyFile(file, fixture);
    }

    this.ready = true;

    return [
      "Fixtures ready. Sandbox sources only; external-provider access is not covered.",
      root.uri,
      "Import multi/a.txt and multi/b.txt together twice, then first/report.txt, second/report.txt, first/report.txt, second/report.txt.",
      "Use the AP-3 buttons. Keep this session open until Clean up AP-3/4 finishes.",
    ];
  }

  async importPair(pick: Pick): Promise<Array<string>> {
    this.requireReady();
    check(this.multiRuns < 2, "Both multi-select runs are complete. Import the report files next.");

    const files = await pick((signal) =>
      Picker.pickFiles({ mode: "copy", initialDirectory: this.folder("multi"), signal }),
    );

    if (files.length === 0) {
      return ["dismissed; multi-select count unchanged"];
    }

    this.track(files);
    check(files.length === 2, "Select exactly multi/a.txt and multi/b.txt together.");
    const expected = [fixtures.a, fixtures.b];
    const matched: Array<Copy> = [];

    for (const file of files) {
      const index = expected.findIndex((fixture) => fixture.name === file.basename);
      const fixture = expected[index];
      check(fixture !== undefined, "Select each of a.txt and b.txt exactly once.");
      expected.splice(index, 1);
      await this.verifyFile(file, fixture);
      matched.push({ file, fixture });
    }

    await this.verifyCopies([...this.copies, ...matched]);
    this.copies.push(...matched);
    this.multiRuns++;

    return [
      `AP-3 multi-select ${this.multiRuns}/2 verified: 2 copies; all earlier copies still match.`,
      ...matched.flatMap(({ file, fixture }) => [file.uri, `sha256: ${fixture.hash}`]),
    ];
  }

  async prepareBrowseFixtures(): Promise<Array<string>> {
    await this.prepare();
    check(this.root !== undefined, "Prepare the fixture directory first.");
    this.ready = false;
    const folder = this.root.createDirectory("folder");
    folder.createDirectory("sub");

    for (const [path, text] of Object.entries({
      "a.txt": "a\n",
      "b.txt": "b\n",
      "sub/c.txt": "c\n",
    })) {
      await FileSystem.createFile(`${folder.uri}${path}`).writeText(text);
    }

    const photo = this.root.createFile("photo.png");
    await photo.writeBase64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    );
    check(photo.info().size === 70, "PNG fixture must contain 70 bytes.");
    await this.root.createFile("notes").writeText("extensionless text\n");
    this.ready = true;

    return [
      "AP-7/8 sandbox fixtures ready.",
      this.root.uri,
      "AP-7: pick folder (a.txt, b.txt, sub). AP-8: pick photo.png with Pick images, then notes with Pick file (copy).",
      "Copies from the ordinary copy/image buttons in this session are tracked for Clean up AP-3/4.",
    ];
  }

  rememberCopies(files: Array<File>): void {
    if (this.root !== undefined) {
      this.track(files);
    }
  }

  async importReport(pick: Pick): Promise<Array<string>> {
    this.requireReady();
    check(this.reportRuns < 4, "All four report imports are complete. Verify AP-3 next.");
    const fixture = this.reportRuns % 2 === 0 ? fixtures.first : fixtures.second;

    const file = await pick((signal) =>
      Picker.pickFile({
        mode: "copy",
        initialDirectory: this.folder(this.reportRuns % 2 === 0 ? "first" : "second"),
        signal,
      }),
    );

    if (file === undefined) {
      return [`dismissed; next source remains ${fixture.path}`];
    }

    this.track([file]);
    await this.verifyFile(file, fixture);
    await this.verifyCopies([...this.copies, { file, fixture }]);
    this.copies.push({ file, fixture });
    this.reportRuns++;

    return [
      `AP-3 report ${this.reportRuns}/4 verified: ${fixture.path}; earlier copies still match.`,
      file.uri,
      `sha256: ${fixture.hash}`,
      this.reportRuns < 4
        ? `Next: ${this.reportRuns % 2 === 0 ? "first" : "second"}/report.txt`
        : "All four report imports recorded. Verify AP-3 after both multi-select runs.",
    ];
  }

  async verify(): Promise<Array<string>> {
    this.requireReady();
    check(
      this.multiRuns === 2 && this.reportRuns === 4,
      "Complete 2 multi-select and 4 report imports first.",
    );
    await this.verifyCopies(this.copies);
    await this.verifyOriginals();

    return [
      "AP-3 PASS (sandbox fixtures): 8 distinct copy URIs and parent folders; all bytes and originals match.",
      "Two multi-select requests plus four single-file duplicate-name requests. No earlier copy was overwritten.",
      ...this.copies.flatMap(({ file, fixture }) => [file.uri, `sha256: ${fixture.hash}`]),
    ];
  }

  async editAndRemove(onProgress: (lines: Array<string>) => void): Promise<Array<string>> {
    await this.verify();
    const target = this.copies.find((copy) => copy.fixture === fixtures.first);
    check(target !== undefined, "Import first/report.txt using the AP-3 action first.");
    // After any attempted mutation, only cleanup is allowed: a retry must not hide a failure.
    this.mutationStarted = true;

    const lines = [
      `AP-4 target: ${target.file.uri}`,
      `Original: ${this.source(target.fixture).uri}`,
    ];

    onProgress([...lines]);
    const edited = `${target.fixture.text}AP-4 edited copy\n`;
    await target.file.writeText("AP-4 edited copy\n", { append: true });
    check(
      (await target.file.text()) === edited,
      "The imported copy did not retain the appended marker.",
    );
    check(
      (await target.file.hash("sha256")) !== target.fixture.hash,
      "The copy hash did not change.",
    );
    await this.verifyOriginals();
    lines.push("After edit: copy bytes changed; all original hashes and text are unchanged.");
    onProgress([...lines]);
    await target.file.remove();
    const removed = FileSystem.createFile(target.file.uri);
    check(!removed.info().exists, "The imported copy still exists after remove().");
    // Confirm the read error too, rather than relying on a nonthrowing metadata getter.
    let missing = false;

    try {
      await removed.text();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "notFound") {
        missing = true;
      } else {
        throw error;
      }
    }

    check(missing, "The imported copy still exists after remove().");
    await this.verifyOriginals();
    await this.verifyCopies(this.copies.filter((copy) => copy !== target));
    lines.push(
      "After removal: copy reports notFound; all original hashes and text are unchanged; 7 other copies still match.",
      "AP-4 PASS (sandbox fixtures). Clean up AP-3/4 before reloading or starting again.",
    );

    return lines;
  }

  async cleanup(): Promise<Array<string>> {
    this.ready = false;

    // Never sweep the library cache or another session's fixture directory.
    for (const [uri, file] of this.ownedCopies) {
      await file.remove({ idempotent: true });
      this.ownedCopies.delete(uri);
    }

    await this.root?.remove({ idempotent: true });
    this.root = undefined;
    this.ready = false;
    this.copies = [];
    this.multiRuns = 0;
    this.reportRuns = 0;
    this.mutationStarted = false;

    return [
      "AP-3/4 fixture directory and tracked copy files removed. Other test imports were left alone.",
    ];
  }

  private requireReady(): void {
    check(this.ready, "Prepare AP-3/4 fixtures first; clean up if preparation failed.");
    check(!this.mutationStarted, "AP-4 has started. Clean up AP-3/4 before another run.");
  }

  private folder(name: string): Directory {
    check(this.root !== undefined, "Prepare AP-3/4 fixtures first.");

    return FileSystem.createDirectory(`${this.root.uri}${name}/`);
  }

  private source(fixture: Fixture): File {
    check(this.root !== undefined, "Prepare AP-3/4 fixtures first.");

    return FileSystem.createFile(`${this.root.uri}${fixture.path}`);
  }

  private track(files: Array<File>): void {
    for (const file of files) {
      check(
        file.uri.startsWith(FileSystem.cacheDirectory),
        "Copy mode returned a non-cache URI; it will not be edited or removed.",
      );
      this.ownedCopies.set(file.uri, file);
    }
  }

  private async verifyFile(file: File, fixture: Fixture): Promise<void> {
    check(file.basename === fixture.name, `Expected basename ${fixture.name}.`);
    check(file.info().size === fixture.text.length, `Unexpected size for ${fixture.path}.`);
    check((await file.hash("sha256")) === fixture.hash, `SHA-256 mismatch for ${fixture.path}.`);
    check((await file.text()) === fixture.text, `Text mismatch for ${fixture.path}.`);
  }

  private async verifyOriginals(): Promise<void> {
    for (const fixture of Object.values(fixtures)) {
      await this.verifyFile(this.source(fixture), fixture);
    }
  }

  private async verifyCopies(copies: Array<Copy>): Promise<void> {
    check(
      new Set(copies.map(({ file }) => file.uri)).size === copies.length,
      "Copy URIs were reused.",
    );
    check(
      new Set(copies.map(({ file }) => file.parentUri)).size === copies.length,
      "Copy parent folders were reused.",
    );

    for (const { file, fixture } of copies) {
      check(file.uri.startsWith(FileSystem.cacheDirectory), "Expected a cache copy.");
      check(file.parentUri !== undefined, "The copy has no parent folder.");
      // Reconstruct to verify actual retained bytes, independent of the returned object's metadata.
      await this.verifyFile(FileSystem.createFile(file.uri), fixture);
    }
  }
}
