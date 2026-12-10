import type { PickerClient } from "../PickerClient";
import { mockAsync, mockCancellableAsync } from "./mockMethod";

const PICKER_CANCELLED = "The picker was cancelled";

/**
 * Fresh {@linkcode PickerClient} mock. Every method rejects as not configured until a test
 * resolves it: `mockResolvedValue(undefined)`, or `[]` for `pickMediaFiles`, plays a dismissed
 * chooser, and `mockResolvedValue(createMockFile(...))` a pick or export. As the real picker does,
 * an unconfigured pick or `exportFile` rejects `cancelled` for an already-aborted signal.
 */
export function createMockPicker(): jest.Mocked<PickerClient> {
  return {
    pickFile: mockCancellableAsync<PickerClient["pickFile"]>(
      "Picker.pickFile",
      (options) => options?.signal,
      PICKER_CANCELLED,
    ),
    pickFiles: mockCancellableAsync<PickerClient["pickFiles"]>(
      "Picker.pickFiles",
      (options) => options?.signal,
      PICKER_CANCELLED,
    ),
    pickDirectory: mockCancellableAsync<PickerClient["pickDirectory"]>(
      "Picker.pickDirectory",
      (options) => options?.signal,
      PICKER_CANCELLED,
    ),
    exportFile: mockCancellableAsync<PickerClient["exportFile"]>(
      "Picker.exportFile",
      (_file, options) => options?.signal,
      PICKER_CANCELLED,
    ),
    pickMediaFile: mockCancellableAsync<PickerClient["pickMediaFile"]>(
      "Picker.pickMediaFile",
      (options) => options?.signal,
      PICKER_CANCELLED,
    ),
    pickMediaFiles: mockCancellableAsync<PickerClient["pickMediaFiles"]>(
      "Picker.pickMediaFiles",
      (options) => options?.signal,
      PICKER_CANCELLED,
    ),
    persist: mockAsync<PickerClient["persist"]>("Picker.persist"),
    listRegistrations: mockAsync<PickerClient["listRegistrations"]>("Picker.listRegistrations"),
    restore: mockAsync<PickerClient["restore"]>("Picker.restore"),
    forget: mockAsync<PickerClient["forget"]>("Picker.forget"),
  };
}

/** Jest replacement for the picker root; use {@linkcode createMockPicker} to restore defaults. */
export const Picker = createMockPicker();
