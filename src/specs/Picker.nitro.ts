import type { HybridObject } from "react-native-nitro-modules";

import type { EntryReference } from "../types/EntryReference";
import type { ExportFileRequest } from "../types/ExportFileRequest";
import type { NitroFileManagerPickMediaRequest } from "../types/NitroFileManagerPickMediaRequest";
import type { PickDirectoryRequest } from "../types/PickDirectoryRequest";
import type { PickerRegistration } from "../types/PickerRegistration";
import type { PickFileRequest } from "../types/PickFileRequest";
import type { Directory } from "./Directory.nitro";
import type { File } from "./File.nitro";
import type { FileSystemEntry } from "./FileSystemEntry.nitro";
import type { PickerOperation } from "./PickerOperation.nitro";

/**
 * The system document picker. A separate root from `FileSystemFactory` because
 * presenting UI needs the app's window or Activity. One chooser, share sheet or
 * open-with menu can be open at a time; a call while one is open rejects `busy`,
 * and a call while the app is not the foreground app rejects `notForeground`
 * (ADR-0002). Every method validates its options before showing anything, so an
 * invalid MIME type rejects without UI.
 */
export interface Picker extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  /** A fresh, single-use native operation for AbortSignal binding in PickerClient. */
  createOperation(): PickerOperation;

  /** Let the user choose one file. Resolves `undefined` when the chooser is dismissed. */
  pickFile(
    operation: PickerOperation,
    request?: PickFileRequest,
    onImportStart?: (count: number) => void,
  ): Promise<File | undefined>;

  /** Let the user choose any number of files. Resolves `[]` when the chooser is dismissed. */
  pickFiles(
    operation: PickerOperation,
    request?: PickFileRequest,
    onImportStart?: (count: number) => void,
  ): Promise<Array<File>>;

  /**
   * Let the user choose one photo or video through the system photo picker and import a copy.
   * Resolves `undefined` when the picker is dismissed. `onImportStart` runs once, with the
   * number of files, after the picker closes with a selection and before the first copy.
   */
  pickMediaFile(
    operation: PickerOperation,
    request: NitroFileManagerPickMediaRequest | undefined,
    onImportStart: (count: number) => void,
  ): Promise<File | undefined>;

  /**
   * Let the user choose photos and videos through the system photo picker and import copies, all
   * or none. Resolves `[]` when the picker is dismissed. `onImportStart` as for `pickMediaFile`.
   */
  pickMediaFiles(
    operation: PickerOperation,
    request: NitroFileManagerPickMediaRequest | undefined,
    onImportStart: (count: number) => void,
  ): Promise<Array<File>>;

  /**
   * Let the user grant a directory. Resolves `undefined` when the chooser is dismissed.
   * The directory is opened in place: iOS under security scope, Android as a
   * Storage Access Framework tree. Durable access is acquired by persist, not by picking.
   */
  pickDirectory(
    operation: PickerOperation,
    request?: PickDirectoryRequest,
  ): Promise<Directory | undefined>;

  /**
   * Let the user choose where a copy of `file` is written. Resolves the destination
   * opened in place, or `undefined` when the chooser is dismissed. The source is
   * never moved or modified; a directory or foreign entry rejects `invalidArgument`
   * and a missing source rejects `notFound` before the chooser appears.
   */
  exportFile(
    operation: PickerOperation,
    file: EntryReference,
    request?: ExportFileRequest,
  ): Promise<File | undefined>;

  /**
   * Establish durable access and commit an independent registration for entry.
   * Returns its opaque identifier only after successful native storage and access checks.
   */
  persist(entry: EntryReference): Promise<string>;

  /** List committed registrations using stored metadata, without resolving provider documents. */
  listRegistrations(): Promise<Array<PickerRegistration>>;

  /**
   * Restore a saved registration. Failures never delete the registration.
   * Missing registrations/sources reject notFound; revoked grants reject permissionDenied.
   */
  restore(token: string): Promise<FileSystemEntry>;

  /** Durably forget one registration; live entries and other registrations retain access. */
  forget(token: string): Promise<void>;
}
