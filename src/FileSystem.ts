import { NitroModules } from "react-native-nitro-modules";

import { FileSystemFactory } from "./FileSystemFactory";
import { setEntryResolver } from "./internal/entryResolver";
import { setRequestOperationFactory } from "./internal/requestOperation";
import type { FileSystemFactory as FileSystemFactorySpec } from "./specs/FileSystemFactory.nitro";

const native = NitroModules.createHybridObject<FileSystemFactorySpec>("FileSystemFactory");

/**
 * The filesystem root: storage locations, disk space, and the factory for
 * `File` and `Directory` objects.
 * @see {@linkcode FileSystemFactory}
 */
export const FileSystem = FileSystemFactory.fromNative(native);

setRequestOperationFactory(() => native.createRequestOperation());

// Watch events name their targets by URI; the entry classes build the objects
// through this resolver rather than importing the root.
setEntryResolver((uri, isDirectory) =>
  isDirectory ? FileSystem.createDirectory(uri) : FileSystem.createFile(uri),
);
