import { FileSystemError } from "../../../src/errors/FileSystemError";
import { toFileSystemError } from "../../../src/errors/toFileSystemError";
import { FILE_SYSTEM_ERROR_CODES } from "../../../src/types/FileSystemErrorCode";

describe("FileSystemError", () => {
  it("formats the message as code and detail and keeps the cause", () => {
    const cause = new Error("disk on fire");
    const error = new FileSystemError("ioError", "Read file: disk on fire", { cause });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("FileSystemError");
    expect(error.code).toBe("ioError");
    expect(error.message).toBe("ioError: Read file: disk on fire");
    expect(error.cause).toBe(cause);
    expect(new FileSystemError("notFound", "x").cause).toBeUndefined();
  });

  it("takes the cause, status and resume data in one options object, like Error", () => {
    const cause = new Error("socket closed");

    const error = new FileSystemError("httpError", "HTTP 404", {
      cause,
      status: 404,
      resumeData: "resume-me",
    });

    expect(error.cause).toBe(cause);
    expect(error.status).toBe(404);
    expect(error.resumeData).toBe("resume-me");

    const plain = new FileSystemError("notFound", "x", {});

    expect([plain.cause, plain.status, plain.resumeData]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("toFileSystemError", () => {
  it.each(FILE_SYSTEM_ERROR_CODES)("parses a native %s message", (code) => {
    const native = new Error(`${code}: Something happened`);
    const error = toFileSystemError(native);
    expect(error.code).toBe(code);
    expect(error.message).toBe(`${code}: Something happened`);
    expect(error.cause).toBe(native);
  });

  it("parses the retryable gate and foreground refusals as their own codes", () => {
    expect(FILE_SYSTEM_ERROR_CODES).toEqual(expect.arrayContaining(["busy", "notForeground"]));
    expect(toFileSystemError(new Error("busy: A picker is already open")).code).toBe("busy");
    expect(
      toFileSystemError(
        new Error("notForeground: The app must be in the foreground; wait for AppState 'active'"),
      ).code,
    ).toBe("notForeground");
  });

  it("finds the code when the runtime prefixes the native message", () => {
    const error = toFileSystemError(
      new Error("HybridFile.text(...): notFound: Open file: no such file"),
    );

    expect(error.code).toBe("notFound");
    expect(error.message).toBe("notFound: Open file: no such file");
  });

  it("drops the JVM stack trace Android appends after the first line", () => {
    const native = new Error(
      "busy: A picker or share presentation is already in progress\n" +
        "\tat com.margelo.nitro.nitrofilemanager.FileSystemPresentationGate.acquire(FileSystemPresentationGate.kt:8)\n" +
        "\tat com.margelo.nitro.nitrofilemanager.SharingRequest.present(SharingRequest.kt:38)",
    );

    const error = toFileSystemError(native);

    expect(error.code).toBe("busy");
    expect(error.message).toBe("busy: A picker or share presentation is already in progress");
    expect(error.cause).toBe(native);
  });

  it("reports unknown for messages without a code and for non-Error values", () => {
    const error = toFileSystemError(new Error("something else entirely"));
    expect(error.code).toBe("unknown");
    expect(error.message).toBe("unknown: something else entirely");
    expect(toFileSystemError("a string").message).toBe("unknown: a string");
    expect(toFileSystemError(undefined).message).toBe("unknown: undefined");
  });

  it("does not mistake a code inside a word or without the separator", () => {
    expect(toFileSystemError(new Error("xnotFound: y")).code).toBe("unknown");
    expect(toFileSystemError(new Error("notFound y")).code).toBe("unknown");
  });

  it("returns an existing FileSystemError unchanged", () => {
    const error = new FileSystemError("invalidPath", "x");
    expect(toFileSystemError(error)).toBe(error);
  });
});
