import { FileSystemError } from "../../../src/errors/FileSystemError";
import { toFileSystemError } from "../../../src/errors/toFileSystemError";
import { FILE_SYSTEM_ERROR_CODES } from "../../../src/types/FileSystemErrorCode";

describe("FileSystemError", () => {
  it("formats the message as code and detail and keeps the cause", () => {
    const cause = new Error("disk on fire");
    const error = new FileSystemError("ioError", "Read file: disk on fire", cause);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("FileSystemError");
    expect(error.code).toBe("ioError");
    expect(error.message).toBe("ioError: Read file: disk on fire");
    expect(error.cause).toBe(cause);
    expect(new FileSystemError("notFound", "x").cause).toBeUndefined();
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

  it("finds the code when the runtime prefixes the native message", () => {
    const error = toFileSystemError(
      new Error("HybridFile.text(...): notFound: Open file: no such file"),
    );

    expect(error.code).toBe("notFound");
    expect(error.message).toBe("notFound: Open file: no such file");
  });

  it("drops the JVM stack trace Android appends after the first line", () => {
    const native = new Error(
      "invalidArgument: A picker or share presentation is already in progress\n" +
        "\tat com.margelo.nitro.nitrofilemanager.FileSystemPresentationGate.acquire(FileSystemPresentationGate.kt:8)\n" +
        "\tat com.margelo.nitro.nitrofilemanager.SharingRequest.present(SharingRequest.kt:38)",
    );

    const error = toFileSystemError(native);

    expect(error.code).toBe("invalidArgument");
    expect(error.message).toBe(
      "invalidArgument: A picker or share presentation is already in progress",
    );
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
