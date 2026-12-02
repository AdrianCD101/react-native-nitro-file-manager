import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { FileSystemTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { code, rejection, setupCacheRoot } from "../harnessSupport";

// example/android/app/src/main/java/com/nitrofilemanagerexample/HarnessDocumentsProvider.kt
const AUTHORITY = "content://com.nitrofilemanagerexample.documents";

const TREE = `${AUTHORITY}/tree/root`;

const RELOCATIONS = ["copy", "move"] as const;

async function names(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

describe("Relocation with a symlink loop in a source parent", () => {
  const base = setupCacheRoot("harness-relocation-parent-loop");

  for (const relocation of RELOCATIONS) {
    it(`rejects ${relocation} before replacing the destination when resolving a parent fails`, async () => {
      const root = base.createDirectory(relocation);
      const originalFolder = root.createDirectory("original");
      const original = originalFolder.createFile("source.txt");
      await original.writeText("original source");
      const aliases = root.createDirectory("aliases");
      const link = `${aliases.uri}link`;
      FileSystemTestHooks.createCacheSymlink(link, originalFolder.uri);
      const source = FileSystem.file(`${link}/source.txt`);
      const sourceUri = source.uri;
      const parent = root.createDirectory("destination");
      const destination = parent.createFile("keep.txt");
      await destination.writeText("original destination");

      PickerTestHooks.holdNextRelocation(sourceUri, 10_000);
      const pending = rejection(source[relocation](destination, { overwrite: true }));

      try {
        await PickerTestHooks.awaitRelocationHold(5000);
        // Replace only the alias after destination resolution, before the canonical path check.
        await aliases.remove();
        aliases.create();
        FileSystemTestHooks.createCacheSymlink(link, link);
      } finally {
        PickerTestHooks.releaseRelocationHold();
      }

      const failure = await pending;
      expect(source.uri).toBe(sourceUri);
      expect(await original.text()).toBe("original source");
      expect(await destination.text()).toBe("original destination");
      expect(await names(parent)).toEqual(["keep.txt"]);
      // API 37 fails the lookup itself. On API 28 and 33 the lookup does not fail on the loop, and
      // the next step meets it and rejects invalidPath (ELOOP); either way before anything changes.
      const lookupFailed = failure.message.includes("Resolve parent folder");
      expect(failure.code).toBe(lookupFailed ? "ioError" : "invalidPath");

      if (Number(Platform.Version) >= 37) {
        expect(lookupFailed).toBe(true);
      }
    });
  }
});

describe("A local Directory destination taken as missing", () => {
  const root = setupCacheRoot("harness-late-relocation-destination");

  for (const relocation of RELOCATIONS) {
    it(`preserves a directory created after ${relocation} with overwrite resolves it as missing`, async () => {
      const parent = root.createDirectory(relocation);
      const source = parent.createDirectory("source");
      const sourceUri = source.uri;
      await source.createFile("new.txt").writeText("source contents");
      const destination = FileSystem.directory(`${parent.uri}destination/`);
      expect(destination.exists).toBe(false);

      PickerTestHooks.holdNextRelocation(sourceUri, 10_000);
      const result = code(source[relocation](destination, { overwrite: true }));

      try {
        // The request has resolved the destination as missing but hasn't started writing to it.
        await PickerTestHooks.awaitRelocationHold(5000);
        const concurrentDestination = parent.createDirectory("destination");
        await concurrentDestination.createFile("keep.txt").writeText("concurrent writer contents");
      } finally {
        PickerTestHooks.releaseRelocationHold();
      }

      expect(await result).toBe("alreadyExists");
      expect(await names(parent)).toEqual(["destination", "source"]);
      expect(await names(destination)).toEqual(["keep.txt"]);
      expect(await FileSystem.file(`${destination.uri}keep.txt`).text()).toBe(
        "concurrent writer contents",
      );
      expect(source.uri).toBe(sourceUri);
      expect(await names(source)).toEqual(["new.txt"]);
      expect(await FileSystem.file(`${sourceUri}new.txt`).text()).toBe("source contents");
    });
  }

  // A rename replaces an empty directory, so a check before it cannot keep one that another
  // writer makes in between.
  for (const [label, options] of [
    ["with", { overwrite: true }],
    ["without", {}],
  ] as const) {
    it(`preserves an empty directory created after a move ${label} overwrite checks the destination and before it renames`, async () => {
      const parent = root.createDirectory(`empty-${label}`);
      const source = parent.createDirectory("source");
      const sourceUri = source.uri;
      await source.createFile("new.txt").writeText("source contents");
      const destination = FileSystem.directory(`${parent.uri}destination/`);
      expect(destination.exists).toBe(false);

      FileSystemTestHooks.holdNextMoveAt("before-rename", 10_000);
      const result = code(source.move(destination, options));

      try {
        // The move has found nothing at the destination and is about to rename onto it.
        await FileSystemTestHooks.awaitMoveHold("before-rename", 5000);
        parent.createDirectory("destination");
      } finally {
        FileSystemTestHooks.releaseMoveHold("before-rename");
      }

      expect(await result).toBe("alreadyExists");
      expect(await names(parent)).toEqual(["destination", "source"]);
      expect(await names(destination)).toEqual([]);
      expect(source.uri).toBe(sourceUri);
      expect(await names(source)).toEqual(["new.txt"]);
      expect(await FileSystem.file(`${sourceUri}new.txt`).text()).toBe("source contents");
    });
  }
});

/**
 * A copy or move in a picked folder must never remove its own source. One document can be
 * reached through several URIs (two trees, or a bare document URI), so the check compares
 * document IDs, not URIs. Each test reads the backing folder through `file://` afterwards: a
 * rejection must come before anything is created, written or removed.
 */
describe("Relocation hazards in Android picked folders", () => {
  const backing = setupCacheRoot("harness-saf");
  const tree = FileSystem.directory(TREE);
  const backingDirectory = (path: string) => FileSystem.directory(`${backing.uri}${path}/`);
  const backingFile = (path: string) => FileSystem.file(`${backing.uri}${path}`);

  beforeEach(async () => {
    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  for (const relocation of RELOCATIONS) {
    it(`rejects a ${relocation} onto a picked folder that contains the source`, async () => {
      const a = tree.createDirectory("a");
      const x = a.createDirectory("x");
      const source = x.createDirectory("x");
      await source.createFile("keep.txt").writeText("keep");
      await x.createFile("other.txt").writeText("other");
      const uri = source.uri;

      // a/x exists, so a destination of a resolves to a/x: the folder holding the source.
      for (const options of [{ overwrite: true }, {}]) {
        expect(await code(source[relocation](a, options))).toBe("invalidArgument");
      }

      expect(source.uri).toBe(uri);
      expect(await backingFile("a/x/x/keep.txt").text()).toBe("keep");
      expect(await backingFile("a/x/other.txt").text()).toBe("other");
      expect(await names(backingDirectory("a"))).toEqual(["x"]);
      expect(await names(backingDirectory("a/x"))).toEqual(["other.txt", "x"]);
      expect(await names(backingDirectory("a/x/x"))).toEqual(["keep.txt"]);
    });

    it(`rejects a ${relocation} of a picked document onto its own name, however it is spelled`, async () => {
      const folder = tree.createDirectory("d");
      const picked = folder.createFile("doc.txt");
      await picked.writeText("keep");
      const uri = picked.uri;

      const destinations = [
        // An existing folder receives a child with the source's name: the document itself.
        folder,
        FileSystem.file(`${TREE}/document/root%2Fd%2Fdoc.txt`),
        // The same document ID through a second tree, and as a bare document.
        FileSystem.file(`${AUTHORITY}/tree/root%2Fd/document/root%2Fd%2Fdoc.txt`),
        FileSystem.file(`${AUTHORITY}/document/root%2Fd%2Fdoc.txt`),
      ];

      for (const destination of destinations) {
        expect([
          destination.uri,
          await code(picked[relocation](destination, { overwrite: true })),
        ]).toEqual([destination.uri, "invalidArgument"]);
      }

      expect(picked.uri).toBe(uri);
      expect(await backingFile("d/doc.txt").text()).toBe("keep");
      expect(await names(backingDirectory("d"))).toEqual(["doc.txt"]);
    });

    it(`rejects a ${relocation} of a bare picked document onto its tree spelling`, async () => {
      const folder = tree.createDirectory("d");
      await folder.createFile("doc.txt").writeText("keep");
      const bare = FileSystem.file(`${AUTHORITY}/document/root%2Fd%2Fdoc.txt`);

      for (const destination of [folder, FileSystem.file(bare.uri)]) {
        expect([
          destination.uri,
          await code(bare[relocation](destination, { overwrite: true })),
        ]).toEqual([destination.uri, "invalidArgument"]);
      }

      expect(await backingFile("d/doc.txt").text()).toBe("keep");
      expect(await names(backingDirectory("d"))).toEqual(["doc.txt"]);
    });
  }

  it("rejects copying or moving a picked folder into its own subtree", async () => {
    const source = tree.createDirectory("a");
    const inner = source.createDirectory("x");
    await inner.createFile("keep.txt").writeText("keep");
    const uri = source.uri;

    // An existing folder receives a child, a/x/a; a missing Directory is the exact destination.
    const destinations = [inner, FileSystem.directory(`${TREE}/document/root%2Fa%2Fx%2Fnew`)];

    for (const relocation of RELOCATIONS) {
      for (const destination of destinations) {
        expect([relocation, destination.uri, await code(source[relocation](destination))]).toEqual([
          relocation,
          destination.uri,
          "invalidArgument",
        ]);
      }
    }

    expect(source.uri).toBe(uri);
    expect(await names(backingDirectory("a"))).toEqual(["x"]);
    expect(await names(backingDirectory("a/x"))).toEqual(["keep.txt"]);
  });
});

function bareDocument(path: string): ReturnType<typeof FileSystem.file> {
  return FileSystem.file(`${AUTHORITY}/document/${encodeURIComponent(`root/${path}`)}`);
}

function pickedDocument(path: string): ReturnType<typeof FileSystem.file> {
  return FileSystem.file(`${TREE}/document/${encodeURIComponent(`root/${path}`)}`);
}

/** A folder in a file's way: `alreadyExists`, or `isADirectory` when `overwrite` would replace it. */
function folderInTheWay(options: { overwrite?: boolean }): string {
  return options.overwrite === true ? "isADirectory" : "alreadyExists";
}

/** A bare document onto the folder that holds it is a hazard on API 29 and later only. */
function holderCode(options: { overwrite?: boolean }): string {
  return Number(Platform.Version) >= 29 ? "invalidArgument" : folderInTheWay(options);
}

/**
 * A bare document URI (`document/<id>`, no tree) is always a file and shows no parents. When the
 * resolved destination is an existing folder, the provider is asked whether it holds the source
 * (API 29 and later). Below API 29 the folder is in the way, by decision: the copy or move
 * rejects `alreadyExists`, or `isADirectory` with `overwrite`.
 */
describe("Relocation hazards for a bare picked document", () => {
  const backing = setupCacheRoot("harness-saf");
  const tree = FileSystem.directory(TREE);
  // HarnessListingProbe records provider calls under the document ID in scope.txt.
  const probe = FileSystem.directory(`${FileSystem.cacheDirectory}harness-listing-probe/`);
  const backingDirectory = (path: string) => FileSystem.directory(`${backing.uri}${path}/`);
  const backingFile = (path: string) => FileSystem.file(`${backing.uri}${path}`);

  beforeEach(async () => {
    await probe.remove({ idempotent: true });

    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  for (const relocation of RELOCATIONS) {
    it(`rejects a ${relocation} of a bare document onto the picked folder that holds it`, async () => {
      const docs = tree.createDirectory("Docs");
      const draft = docs.createDirectory("draft");
      await draft.createFile("draft").writeText("near");
      await draft.createDirectory("deep").createFile("draft").writeText("deep");
      const listed = (await tree.list()).find((entry) => entry.basename === "Docs");

      if (listed === undefined) {
        throw new Error("Expected Docs in the picked folder's listing");
      }

      // Docs/draft exists, so a destination of Docs resolves to Docs/draft: the folder that holds
      // each source, directly or below deep/. The listed Docs reaches the same folder.
      const sources = [bareDocument("Docs/draft/draft"), bareDocument("Docs/draft/deep/draft")];

      for (const source of sources) {
        for (const destination of [docs, listed]) {
          for (const options of [{ overwrite: true }, {}]) {
            expect([
              source.uri,
              destination.uri,
              options,
              await code(source[relocation](destination, options)),
            ]).toEqual([source.uri, destination.uri, options, holderCode(options)]);
          }
        }
      }

      expect(await names(backingDirectory("Docs"))).toEqual(["draft"]);
      expect(await names(backingDirectory("Docs/draft"))).toEqual(["deep", "draft"]);
      expect(await names(backingDirectory("Docs/draft/deep"))).toEqual(["draft"]);
      expect(await backingFile("Docs/draft/draft").text()).toBe("near");
      expect(await backingFile("Docs/draft/deep/draft").text()).toBe("deep");
    });

    it(`rejects a ${relocation} of a bare document onto a folder that does not hold it as in the way`, async () => {
      await tree.createDirectory("src").createFile("draft").writeText("keep");
      const docs = tree.createDirectory("Docs");
      await docs.createDirectory("draft").createFile("other.txt").writeText("other");
      const source = bareDocument("src/draft");

      // Docs/draft is a folder, but it holds other.txt, not the source.
      for (const options of [{ overwrite: true }, {}]) {
        expect([options, await code(source[relocation](docs, options))]).toEqual([
          options,
          folderInTheWay(options),
        ]);
      }

      expect(await backingFile("src/draft").text()).toBe("keep");
      expect(await names(backingDirectory("Docs/draft"))).toEqual(["other.txt"]);
    });
  }

  it("copies a bare document with overwrite onto an existing file in a picked folder", async () => {
    await tree.createDirectory("src").createFile("doc.txt").writeText("new");
    const dst = tree.createDirectory("dst");
    await dst.createFile("doc.txt").writeText("old");

    expect(await code(bareDocument("src/doc.txt").copy(dst, { overwrite: true }))).toBe(
      "fulfilled",
    );

    expect(await backingFile("dst/doc.txt").text()).toBe("new");
    expect(await backingFile("src/doc.txt").text()).toBe("new");
    expect(await names(backingDirectory("dst"))).toEqual(["doc.txt"]);
  });

  it("makes the same provider calls in the destination folder as the picked-tree spelling", async () => {
    await tree.createDirectory("src").createFile("doc.txt").writeText("new");
    const dst = tree.createDirectory("dst");
    probe.create();
    const events = probe.createFile("events.txt");
    const scope = probe.createFile("scope.txt");

    // Every recorded call on dst and below, in order. Staging names are random.
    const trace = async (spelling: typeof bareDocument, options: { overwrite?: boolean }) => {
      await events.writeText("");
      await scope.writeText("root/dst");
      expect(await code(spelling("src/doc.txt").copy(dst, options))).toBe("fulfilled");
      await scope.remove();
      const lines = (await events.text()).split("\n").filter((line) => line.length > 0);

      return lines.map((line) => line.replaceAll(/\.nfm-copy-[^/\t]+/g, ".nfm-copy-*"));
    };

    try {
      // The name is free.
      const bareFree = await trace(bareDocument, {});
      await backingFile("dst/doc.txt").remove();
      const pickedFree = await trace(pickedDocument, {});
      // dst/doc.txt now exists: an overwrite onto an existing file.
      const bareOverwrite = await trace(bareDocument, { overwrite: true });
      const pickedOverwrite = await trace(pickedDocument, { overwrite: true });

      expect(bareFree.length).toBeGreaterThan(0);
      // The destination is missing or a file, so the provider is never asked whether it holds the source.
      expect(
        [...bareFree, ...bareOverwrite].filter((line) => line.startsWith("isChild\t")),
      ).toEqual([]);
      expect(bareFree).toEqual(pickedFree);
      expect(bareOverwrite).toEqual(pickedOverwrite);
      expect(await backingFile("dst/doc.txt").text()).toBe("new");
    } finally {
      await probe.remove({ idempotent: true });
    }
  });
});

// The provider's second tree, whose document IDs reveal no parent (HarnessOpaqueIds.kt).
const OPAQUE_TREE = `${AUTHORITY}/tree/opaque`;

/** A folder of each kind makes the provider's child listing fail, with the code the call rejects. */
const LOOKUP_FAULTS = [
  ["loading-sub", "ioError"],
  ["nocursor-sub", "ioError"],
  ["unlistable-sub", "permissionDenied"],
] as const;

/** The folder as an app restores it from a saved URI: it knows no parents. */
function fromSavedUri(folder: Directory): Directory {
  return FileSystem.directory(folder.uri);
}

/** The relocation's outcome when it cannot ask the provider, as on API 23 to 28. */
function withoutChildDocumentCheck(relocate: () => Promise<void>): Promise<string> {
  FileSystemTestHooks.skipNextChildDocumentCheck();

  return code(relocate());
}

/**
 * Android 6 to 9 (API 23 to 28) cannot ask a provider whether one document lies inside another, so
 * when a document ID shows no parents, as with cloud providers, the check must find them itself.
 * The provider's opaque tree has such IDs, and each relocation below first skips the
 * provider's own answer, so a current emulator checks as those versions do. Folders are wrapped
 * again from their URIs, as an app restores a saved URI, so they know no parents.
 */
describe("Relocation hazards in Android picked folders with opaque document IDs", () => {
  const backing = setupCacheRoot("harness-saf-opaque");
  const pathBacking = setupCacheRoot("harness-saf");
  const tree = FileSystem.directory(OPAQUE_TREE);
  const backingDirectory = (path: string) => FileSystem.directory(`${backing.uri}${path}/`);
  const backingFile = (path: string) => FileSystem.file(`${backing.uri}${path}`);

  /** Projects/app/app holds keep.txt, and Projects/app also holds other.txt. */
  async function createProjects() {
    const projects = tree.createDirectory("Projects");
    const app = projects.createDirectory("app");
    const inner = app.createDirectory("app");
    await inner.createFile("keep.txt").writeText("keep");
    await app.createFile("other.txt").writeText("other");

    return { projects, app, inner };
  }

  async function expectProjectsUnchanged(): Promise<void> {
    expect(await names(backingDirectory("Projects"))).toEqual(["app"]);
    expect(await names(backingDirectory("Projects/app"))).toEqual(["app", "other.txt"]);
    expect(await names(backingDirectory("Projects/app/app"))).toEqual(["keep.txt"]);
    expect(await backingFile("Projects/app/app/keep.txt").text()).toBe("keep");
  }

  beforeEach(async () => {
    FileSystemTestHooks.resetChildDocumentCheck();

    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  afterEach(() => {
    FileSystemTestHooks.resetChildDocumentCheck();
  });

  for (const relocation of RELOCATIONS) {
    it(`rejects a ${relocation} onto a folder that holds the source`, async () => {
      const created = await createProjects();
      const source = fromSavedUri(created.inner);
      const uri = source.uri;
      // Only the provider knows where the source lies.
      expect(source.parentUri).toBeUndefined();

      // Projects/app exists, so a destination of Projects resolves to Projects/app: the folder
      // holding the source, which an overwrite would remove with the source inside it.
      for (const options of [{ overwrite: true }, {}]) {
        expect(
          await withoutChildDocumentCheck(() =>
            source[relocation](fromSavedUri(created.projects), options),
          ),
        ).toBe("invalidArgument");
      }

      expect(source.uri).toBe(uri);
      await expectProjectsUnchanged();
    });

    it(`rejects a ${relocation} of a folder into its own subtree`, async () => {
      const created = await createProjects();
      const source = fromSavedUri(created.projects);

      // Projects/app/app exists, so it receives a child, Projects/app/app/Projects: inside the source.
      expect(
        await withoutChildDocumentCheck(() => source[relocation](fromSavedUri(created.inner))),
      ).toBe("invalidArgument");

      await expectProjectsUnchanged();
    });

    it(`rejects a ${relocation} of listed entries onto a folder that holds the source`, async () => {
      const { projects, inner } = await createProjects();
      const deepest = inner.createDirectory("app");
      await deepest.createFile("deep.txt").writeText("deep");
      // A listed entry knows only the folder it was listed from, so each holder below sits more
      // than one folder above the source.
      const [listedSource] = await fromSavedUri(inner).list();
      const [listedApp] = await fromSavedUri(projects).list();
      const [listedProjects] = await tree.list();

      if (!listedSource.isDirectory || !listedApp.isDirectory || !listedProjects.isDirectory) {
        throw new Error("Expected folders");
      }

      // From a listing, into one, and between two: Projects resolves to Projects/app, and
      // Projects/app to Projects/app/app, each holding Projects/app/app/app.
      const overwrite = { overwrite: true };
      expect([
        await withoutChildDocumentCheck(() =>
          listedSource[relocation](fromSavedUri(projects), overwrite),
        ),
        await withoutChildDocumentCheck(() =>
          fromSavedUri(deepest)[relocation](listedApp, overwrite),
        ),
        await withoutChildDocumentCheck(() => listedSource[relocation](listedProjects, overwrite)),
      ]).toEqual(["invalidArgument", "invalidArgument", "invalidArgument"]);

      expect(await backingFile("Projects/app/app/app/deep.txt").text()).toBe("deep");
      expect(await names(backingDirectory("Projects/app"))).toEqual(["app", "other.txt"]);
      expect(await names(backingDirectory("Projects/app/app"))).toEqual(["app", "keep.txt"]);
    });
  }

  it("moves a folder between entries with opaque IDs when it is not a hazard", async () => {
    const { inner } = await createProjects();
    const source = fromSavedUri(inner);
    const archive = fromSavedUri(tree.createDirectory("Archive"));

    FileSystemTestHooks.skipNextChildDocumentCheck();
    await source.move(archive);

    const [moved] = await archive.list();
    expect(source.uri).toBe(moved.uri);
    expect(await backingFile("Archive/app/keep.txt").text()).toBe("keep");
    expect(await names(backingDirectory("Projects/app"))).toEqual(["other.txt"]);
  });

  it("leaves a folder relocated onto a same-named file to the kind check", async () => {
    const source = tree.createDirectory("src");
    await source.createFile("keep.txt").writeText("keep");
    const archive = tree.createDirectory("Archive");
    await archive.createFile("src").writeText("file");

    // Archive/src is a file, which holds nothing, so the check must not search it: the call
    // gets the verdict it gets when the provider is asked.
    for (const relocation of RELOCATIONS) {
      for (const options of [{ overwrite: true }, {}]) {
        const relocate = () => fromSavedUri(source)[relocation](fromSavedUri(archive), options);
        const asked = await code(relocate());
        expect([
          relocation,
          asked === "fulfilled",
          await withoutChildDocumentCheck(relocate),
        ]).toEqual([relocation, false, asked]);
      }
    }

    expect(await names(backingDirectory("src"))).toEqual(["keep.txt"]);
    expect(await names(backingDirectory("Archive"))).toEqual(["src"]);
    expect(await backingFile("Archive/src").text()).toBe("file");
  });

  for (const [fault, expected] of LOOKUP_FAULTS) {
    it(`rejects ${expected} when the lookup cannot list a ${fault} folder`, async () => {
      const source = tree.createDirectory("src");
      await source.createFile("keep.txt").writeText("keep");
      const archive = tree.createDirectory("Archive");
      archive.createDirectory("src").createDirectory(fault);

      // Archive/src exists, so a destination of Archive resolves to it. Only the search for the
      // source below Archive/src lists the faulty folder: an overwrite removes Archive/src whole.
      for (const relocation of RELOCATIONS) {
        for (const options of [{ overwrite: true }, {}]) {
          expect([
            relocation,
            await withoutChildDocumentCheck(() =>
              fromSavedUri(source)[relocation](fromSavedUri(archive), options),
            ),
          ]).toEqual([relocation, expected]);
        }
      }

      expect(await names(backingDirectory("src"))).toEqual(["keep.txt"]);
      expect(await names(backingDirectory("Archive"))).toEqual(["src"]);
      expect(await names(backingDirectory("Archive/src"))).toEqual([fault]);
    });
  }

  it("makes no extra provider queries for path-shaped IDs, which show every parent", async () => {
    const folder = FileSystem.directory(TREE).createDirectory("probe");
    const source = folder.createDirectory("src");
    await source.createFile("keep.txt").writeText("keep");
    const destination = folder.createDirectory("dst");
    destination.createDirectory("src");
    const probe = FileSystem.directory(`${FileSystem.cacheDirectory}harness-listing-probe/`);
    await probe.remove({ idempotent: true });
    probe.create();
    const events = probe.createFile("events.txt");
    const scope = probe.createFile("scope.txt");

    // dst/src exists, so the copy rejects alreadyExists after the check, and both runs see the
    // same folders. A search would add child listings and metadata queries to the skipped run.
    async function traced(skipChildDocumentCheck: boolean): Promise<[string, Array<string>]> {
      await events.writeText("");
      await scope.writeText("root/probe");

      if (skipChildDocumentCheck) {
        FileSystemTestHooks.skipNextChildDocumentCheck();
      }

      const outcome = await code(fromSavedUri(source).copy(fromSavedUri(destination)));
      await scope.writeText("");

      // Only the listings and metadata queries a search makes: the provider's own check may be
      // traced too, and only one of the two runs makes it.
      const searchable = (await events.text())
        .split("\n")
        .filter((line) => line.startsWith("children\t") || line.startsWith("metadata\t"));

      return [outcome, searchable];
    }

    try {
      const asked = await traced(false);
      const skipped = await traced(true);
      expect(asked[0]).toBe("alreadyExists");
      expect(asked[1].length).toBeGreaterThan(0);
      expect(skipped).toEqual(asked);
    } finally {
      await probe.remove({ idempotent: true });
      await FileSystem.directory(`${pathBacking.uri}probe/`).remove({ idempotent: true });
    }
  });
});

const OVERWRITES = [
  ["with", { overwrite: true }],
  ["without", {}],
] as const;

/** The provider's document ID of a picked-tree folder, the last part of its URI. */
function documentIdOf(folder: Directory): string {
  const marker = "/document/";

  return decodeURIComponent(folder.uri.slice(folder.uri.lastIndexOf(marker) + marker.length));
}

/**
 * On API 29 and later the check asks the provider whether one document lies inside another. When
 * that call fails, the check searches the folders as on API 23 to 28 instead of passing. The
 * Harness provider's next `isChildDocument` call about the folder a fault names throws
 * (`HarnessCopyFaults`); the framework's own tree checks ask about the tree root, which no fault
 * names. Folders are wrapped again from their URIs, so they know no parents.
 */
describe("Relocation hazards in Android picked folders when the provider's check fails", () => {
  const backing = setupCacheRoot("harness-saf-opaque");
  const pathBacking = setupCacheRoot("harness-saf");
  const faults = setupCacheRoot("harness-copy-faults");
  const tree = FileSystem.directory(OPAQUE_TREE);
  const backingDirectory = (path: string) => FileSystem.directory(`${backing.uri}${path}/`);
  const backingFile = (path: string) => FileSystem.file(`${backing.uri}${path}`);

  /** Projects/app/app holds keep.txt, and Projects/app also holds other.txt. */
  async function createProjects() {
    const projects = tree.createDirectory("Projects");
    const app = projects.createDirectory("app");
    const inner = app.createDirectory("app");
    await inner.createFile("keep.txt").writeText("keep");
    await app.createFile("other.txt").writeText("other");

    return { projects, app, inner };
  }

  async function expectProjectsUnchanged(): Promise<void> {
    expect(await names(backingDirectory("Projects"))).toEqual(["app"]);
    expect(await names(backingDirectory("Projects/app"))).toEqual(["app", "other.txt"]);
    expect(await names(backingDirectory("Projects/app/app"))).toEqual(["keep.txt"]);
    expect(await backingFile("Projects/app/app/keep.txt").text()).toBe("keep");
  }

  /**
   * The relocation's outcome when the provider's next check about `folder` throws. The fault is
   * armed as the last step before the call, and the call must use it up.
   */
  async function withFailedCheck(
    folder: Directory,
    relocate: () => Promise<void>,
  ): Promise<string> {
    await faults.createFile("next-is-child").writeText(documentIdOf(folder));
    const outcome = await code(relocate());
    // Below API 29 the provider is never asked, so the fault stays armed.
    expect(await names(faults)).toEqual(Number(Platform.Version) >= 29 ? [] : ["next-is-child"]);

    return outcome;
  }

  beforeEach(async () => {
    // The provider is asked: no skip from an earlier suite may remain.
    FileSystemTestHooks.resetChildDocumentCheck();

    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  // Also when the call never used the fault, so it cannot fire in a later test.
  afterEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }
  });

  for (const relocation of RELOCATIONS) {
    for (const [overwrite, options] of OVERWRITES) {
      it(`rejects a ${relocation} ${overwrite} overwrite onto a folder that holds the source when the provider's check fails`, async () => {
        const created = await createProjects();
        const source = fromSavedUri(created.inner);
        const uri = source.uri;

        // Projects/app exists, so a destination of Projects resolves to Projects/app: the folder
        // holding the source. The provider is asked whether Projects/app holds it, and fails.
        expect(
          await withFailedCheck(created.app, () =>
            source[relocation](fromSavedUri(created.projects), options),
          ),
        ).toBe("invalidArgument");

        expect(source.uri).toBe(uri);
        await expectProjectsUnchanged();
      });
    }

    it(`rejects a ${relocation} of a folder into its own subtree when the provider's check fails`, async () => {
      const created = await createProjects();

      // Projects/app/app exists, so it receives a child, Projects/app/app/Projects: inside the
      // source. The provider is asked whether Projects holds Projects/app/app, and fails.
      expect(
        await withFailedCheck(created.projects, () =>
          fromSavedUri(created.projects)[relocation](fromSavedUri(created.inner)),
        ),
      ).toBe("invalidArgument");

      await expectProjectsUnchanged();
    });
  }

  it("moves a folder that is not a hazard when the provider's check fails", async () => {
    const { inner } = await createProjects();
    const source = fromSavedUri(inner);
    const archive = fromSavedUri(tree.createDirectory("Archive"));

    // Archive receives Archive/app. The provider is asked whether the source holds Archive, and
    // fails; the search of the source finds only keep.txt.
    expect(await withFailedCheck(inner, () => source.move(archive))).toBe("fulfilled");

    const [moved] = await archive.list();
    expect(source.uri).toBe(moved.uri);
    expect(await backingFile("Archive/app/keep.txt").text()).toBe("keep");
    expect(await names(backingDirectory("Projects/app"))).toEqual(["other.txt"]);
  });

  it("rejects ioError when the provider's check fails and the search meets a folder still loading", async () => {
    const source = tree.createDirectory("src");
    await source.createFile("keep.txt").writeText("keep");
    const archive = tree.createDirectory("Archive");
    const held = archive.createDirectory("src");
    held.createDirectory("loading-sub");

    // Archive/src exists, so a destination of Archive resolves to it, and an overwrite would remove
    // it whole. The provider is asked whether it holds the source, and fails; the search then
    // lists loading-sub, which is still loading.
    expect(
      await withFailedCheck(held, () =>
        fromSavedUri(source).copy(fromSavedUri(archive), { overwrite: true }),
      ),
    ).toBe("ioError");

    expect(await names(backingDirectory("src"))).toEqual(["keep.txt"]);
    expect(await names(backingDirectory("Archive"))).toEqual(["src"]);
    expect(await names(backingDirectory("Archive/src"))).toEqual(["loading-sub"]);
  });

  it("makes the same queries for path-shaped IDs when the provider's check fails", async () => {
    const folder = FileSystem.directory(TREE).createDirectory("probe");
    const source = folder.createDirectory("src");
    await source.createFile("keep.txt").writeText("keep");
    const destination = folder.createDirectory("dst");
    const held = destination.createDirectory("src");
    const probe = FileSystem.directory(`${FileSystem.cacheDirectory}harness-listing-probe/`);
    await probe.remove({ idempotent: true });
    probe.create();
    const events = probe.createFile("events.txt");
    const scope = probe.createFile("scope.txt");

    // dst/src exists, so the copy rejects alreadyExists after the check. The provider is asked
    // whether dst/src holds the source; the IDs show every parent, so a failed answer must not
    // add the child listings and metadata queries of a search.
    const relocate = () => fromSavedUri(source).copy(fromSavedUri(destination));

    async function traced(failCheck: boolean): Promise<[string, Array<string>]> {
      await events.writeText("");
      await scope.writeText("root/probe");
      const outcome = failCheck ? await withFailedCheck(held, relocate) : await code(relocate());
      await scope.writeText("");

      const searchable = (await events.text())
        .split("\n")
        .filter((line) => line.startsWith("children\t") || line.startsWith("metadata\t"));

      return [outcome, searchable];
    }

    try {
      const answered = await traced(false);
      const failed = await traced(true);
      expect(answered[0]).toBe("alreadyExists");
      expect(answered[1].length).toBeGreaterThan(0);
      expect(failed).toEqual(answered);
    } finally {
      await probe.remove({ idempotent: true });
      await FileSystem.directory(`${pathBacking.uri}probe/`).remove({ idempotent: true });
    }
  });
});
