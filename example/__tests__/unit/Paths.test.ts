/// <reference types="node" />

import { posix as node } from "node:path";

import { expect } from "@jest/globals";

import { FileSystemError } from "../../../src/errors/FileSystemError";
import { createMockDirectory, createMockFile } from "../../../src/mock";
import { Paths } from "../../../src/paths/Paths";

/**
 * Plain paths follow Node's `path.posix`, so those cases are checked against
 * Node itself. URI cases pin the behaviour this library adds: decoding once,
 * re-encoding with the native character set, and directory URIs ending in `/`.
 */

const PLAIN_PATHS = [
  "",
  ".",
  "/",
  "//",
  "a",
  "a/",
  "/a",
  "/a/",
  "/a/b.txt",
  "/a/b/",
  "/a//b///c",
  "/a/./b/../c/",
  "a/../..",
  "../a/b",
  "./a/b/",
  "/a/b/..",
  "/..",
  "/a/.hidden",
  "/a/.hidden.txt",
  "/a/name.tar.gz",
  "/a/trailing.",
  "/a/..b",
  "/a/b/...",
  "/a b/c d.txt",
];

describe("Paths on plain paths matches path.posix", () => {
  it.each(PLAIN_PATHS)(
    "normalize, dirname, basename, extname, parse, isAbsolute for %j",
    (path) => {
      expect(Paths.normalize(path)).toBe(node.normalize(path));
      expect(Paths.dirname(path)).toBe(node.dirname(path));
      expect(Paths.basename(path)).toBe(node.basename(path));
      expect(Paths.extname(path)).toBe(node.extname(path));
      expect(Paths.parse(path)).toEqual(node.parse(path));
      expect(Paths.isAbsolute(path)).toBe(node.isAbsolute(path));
    },
  );

  it.each([
    ["/a/b", ".txt"],
    ["/a/b.txt", ".txt"],
    ["/a/b.txt/", ".txt"],
    ["/a/b.txt", "b.txt"],
    [".txt", ".txt"],
    ["/a/b.txt", "txt"],
    ["/a/b.txt", ""],
  ])("basename(%j, %j) strips a matching suffix", (path, suffix) => {
    expect(Paths.basename(path, suffix)).toBe(node.basename(path, suffix));
  });

  it.each([
    [["/a", "b", "c.txt"]],
    [["/a/", "/b/", "c/"]],
    [["a", "..", "..", "b"]],
    [["", ""]],
    [[]],
    [["/a", "", "b"]],
    [["/a", "./b", "../c"]],
  ])("join(%j)", (segments) => {
    const [base = "", ...rest] = segments;
    expect(Paths.join(base, ...rest)).toBe(node.join(...segments));
  });

  it.each([
    ["/a/b", "/a/b"],
    ["/a/b", "/a/b/c"],
    ["/a/b/c", "/a/b"],
    ["/a/b", "/a/c/d"],
    ["/", "/a"],
    ["/a", "/"],
    ["/a/b/", "/a/b/c/"],
    ["/a/../b", "/b/c"],
    ["a/b", "a/c"],
    ["/abc", "/abd"],
  ])("relative(%j, %j)", (from, to) => {
    expect(Paths.relative(from, to)).toBe(node.relative(from, to));
  });
});

describe("Paths input validation", () => {
  it.each([null, undefined, 123, true, {}, { uri: 123 }, { uri: null }])(
    "rejects invalid path input %j with invalidArgument",
    (input) => {
      expect(() => {
        // @ts-expect-error Exercise malformed inputs from untyped JavaScript callers.
        Paths.normalize(input);
      }).toThrow(expect.objectContaining({ code: "invalidArgument" }));
    },
  );
});

describe("Paths on content URIs", () => {
  // A document URI's path is a provider's encoded document ID, not a path: its name is the
  // provider's display name, and a child's URI is the provider's to make.
  const document =
    "content://com.android.externalstorage.documents/tree/primary%3ADocs/document/primary%3ADocs%2Freport.pdf";

  const helpers: Array<[string, (input: string | ReturnType<typeof createMockFile>) => void]> = [
    [
      "join",
      (input) => {
        Paths.join(input, "x.txt");
      },
    ],
    [
      "dirname",
      (input) => {
        Paths.dirname(input);
      },
    ],
    [
      "basename",
      (input) => {
        Paths.basename(input);
      },
    ],
    [
      "extname",
      (input) => {
        Paths.extname(input);
      },
    ],
    [
      "parse",
      (input) => {
        Paths.parse(input);
      },
    ],
    [
      "normalize",
      (input) => {
        Paths.normalize(input);
      },
    ],
    [
      "relative from",
      (input) => {
        Paths.relative(input, "file:///a");
      },
    ],
    [
      "relative to",
      (input) => {
        Paths.relative("file:///a", input);
      },
    ],
    [
      "isAbsolute",
      (input) => {
        Paths.isAbsolute(input);
      },
    ],
  ];

  it.each(helpers)("%s rejects a content URI string or entry with unsupportedScheme", (_, call) => {
    for (const input of [
      document,
      "CONTENT://media/external/images/media/42",
      createMockFile(document),
    ]) {
      expect(() => call(input)).toThrow(
        expect.objectContaining({ name: "FileSystemError", code: "unsupportedScheme" }),
      );
    }
  });

  it("still accepts a plain path that only mentions content", () => {
    expect(Paths.basename("/a/content:/b.txt")).toBe("b.txt");
    expect(Paths.basename("file:///a/content%3A/b.txt")).toBe("b.txt");
  });
});

describe("Paths on URIs", () => {
  const documents = "file:///data/user/0/app/files/";

  it("joins plain segments onto a URI and encodes them like the native uri", () => {
    expect(Paths.join(documents, "reports", "q3 2026.pdf")).toBe(
      "file:///data/user/0/app/files/reports/q3%202026.pdf",
    );
    expect(Paths.join(documents, "caf\u00e9.txt")).toBe(`${documents}caf%C3%A9.txt`);
    expect(Paths.join(documents, "100%.txt")).toBe(`${documents}100%25.txt`);
    expect(Paths.join(documents, "a?b#c.txt")).toBe(`${documents}a%3Fb%23c.txt`);
    expect(Paths.join(documents, "ok-._~!$&'()*+,:=@.txt")).toBe(
      `${documents}ok-._~!$&'()*+,:=@.txt`,
    );
  });

  it("preserves a trailing slash so joined directories stay directory URIs", () => {
    expect(Paths.join(documents, "sub/")).toBe(`${documents}sub/`);
    expect(Paths.join(documents, "sub", "deeper/")).toBe(`${documents}sub/deeper/`);
    expect(Paths.join("file:///a", "b")).toBe("file:///a/b");
  });

  it("resolves dot segments and repeated slashes inside a URI path", () => {
    expect(Paths.join(documents, "a", "..", "b", "./c.txt")).toBe(`${documents}b/c.txt`);
    expect(Paths.normalize("file:///a//b/./c/../d/")).toBe("file:///a/b/d/");
    expect(Paths.normalize("file:///a/../..")).toBe("file:///");
    expect(Paths.join("file:///", "..", "a")).toBe("file:///a");
  });

  it("keeps the spelling of existing escapes in URI results", () => {
    expect(Paths.normalize("file:///a%20b/../c%C3%A9/")).toBe("file:///c%C3%A9/");
    expect(Paths.normalize(`${documents}caf%c3%a9.txt`)).toBe(`${documents}caf%c3%a9.txt`);
    expect(Paths.normalize("file:///lit%2520.txt")).toBe("file:///lit%2520.txt");
  });

  it("never treats an encoded slash or NUL as structure", () => {
    expect(Paths.basename("file:///a/b%2Fc.txt")).toBe("b%2Fc.txt");
    expect(Paths.normalize("file:///a/b%2Fc")).toBe("file:///a/b%2Fc");
    expect(Paths.dirname("file:///a/b%2Fc")).toBe("file:///a/");
    expect(Paths.basename("file:///a/b%00")).toBe("b%00");
  });

  it("leaves a malformed escape alone", () => {
    expect(Paths.basename("file:///a/50%.txt")).toBe("50%.txt");
    expect(Paths.dirname("file:///a/50%.txt")).toBe("file:///a/");
  });

  it("returns parent URIs ending in a slash from dirname", () => {
    expect(Paths.dirname(`${documents}reports/q3%202026.pdf`)).toBe(`${documents}reports/`);
    expect(Paths.dirname(`${documents}reports/`)).toBe(documents);
    expect(Paths.dirname("file:///a")).toBe("file:///");
    expect(Paths.dirname("file:///")).toBe("file:///");
  });

  it("returns decoded names from basename, extname, and parse", () => {
    const uri = `${documents}reports/q3%202026.tar.gz`;
    expect(Paths.basename(uri)).toBe("q3 2026.tar.gz");
    expect(Paths.basename(uri, ".gz")).toBe("q3 2026.tar");
    expect(Paths.basename(`${documents}reports/`)).toBe("reports");
    expect(Paths.extname(uri)).toBe(".gz");
    expect(Paths.parse(uri)).toEqual({
      root: "/",
      dir: "/data/user/0/app/files/reports",
      base: "q3 2026.tar.gz",
      ext: ".gz",
      name: "q3 2026.tar",
    });
  });

  it("treats a URI without a path as the root", () => {
    expect(Paths.join("asset://localhost", "harness", "hello.txt")).toBe(
      "asset://localhost/harness/hello.txt",
    );
    expect(Paths.basename("file://")).toBe("");
    expect(Paths.dirname("file://")).toBe("file:///");
    expect(Paths.normalize("asset://localhost")).toBe("asset://localhost/");
  });

  it("computes relative paths between URIs with the same prefix", () => {
    expect(Paths.relative(documents, `${documents}reports/q3%202026.pdf`)).toBe(
      "reports/q3 2026.pdf",
    );
    expect(Paths.relative(`${documents}a/b/`, `${documents}c/d.txt`)).toBe("../../c/d.txt");
    expect(Paths.relative(documents, documents)).toBe("");
  });

  it("rejects relative between different prefixes or mixed forms", () => {
    for (const [from, to] of [
      ["file:///a", "asset://localhost/a"],
      ["file:///a", "/a"],
      ["/a", "file:///a"],
    ] as const) {
      let caught: unknown;

      try {
        Paths.relative(from, to);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(FileSystemError);

      if (!(caught instanceof FileSystemError)) {
        continue;
      }

      expect(caught.code).toBe("invalidArgument");
    }
  });

  it("reports every URI as absolute", () => {
    expect(Paths.isAbsolute("file:///a")).toBe(true);
    expect(Paths.isAbsolute("asset://localhost/a")).toBe(true);
    expect(Paths.isAbsolute("relative/path")).toBe(false);
  });

  it("does not mistake a Windows drive or a bare scheme for a URI", () => {
    expect(Paths.isAbsolute("c:/a")).toBe(false);
    expect(Paths.basename("mailto:someone")).toBe("mailto:someone");
    expect(Paths.dirname("file:/a/b")).toBe("file:/a");
  });

  it("accepts File and Directory objects by their uri", () => {
    const directory = createMockDirectory(`${documents}reports/`);
    const file = createMockFile(`${documents}reports/q3%202026.pdf`);
    expect(Paths.join(directory, "q3 2026.pdf")).toBe(file.uri);
    expect(Paths.dirname(file)).toBe(directory.uri);
    expect(Paths.basename(file)).toBe("q3 2026.pdf");
    expect(Paths.extname(file)).toBe(".pdf");
    expect(Paths.relative(directory, file)).toBe("q3 2026.pdf");
    expect(Paths.isAbsolute(directory)).toBe(true);
    expect(Paths.parse(directory).base).toBe("reports");
  });
});
