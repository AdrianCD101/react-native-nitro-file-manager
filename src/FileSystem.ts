import { NitroModules } from "react-native-nitro-modules";

import { FileSystemClient } from "./FileSystemClient";
import { setEntryResolver } from "./internal/entryResolver";
import { setRequestOperationFactory } from "./internal/requestOperation";
import type { FileSystemFactory as FileSystemFactorySpec } from "./specs/FileSystemFactory.nitro";

const native = NitroModules.createHybridObject<FileSystemFactorySpec>("FileSystemFactory");

/**
 * The filesystem root: storage locations, disk space, and the factory for
 * `File` and `Directory` objects.
 * @see {@linkcode FileSystemClient}
 */
export const FileSystem = FileSystemClient.fromNative(native);

setRequestOperationFactory(() => native.createRequestOperation());

// Entry classes build watch targets through this rather than importing the root.
setEntryResolver((uri, isDirectory) =>
  isDirectory ? FileSystem.directory(uri) : FileSystem.file(uri),
);
