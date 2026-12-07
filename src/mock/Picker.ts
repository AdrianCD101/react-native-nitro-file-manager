import type { PickerClient } from "../PickerClient";
import { mockAsync, mockCancellableAsync } from "./mockMethod";

/** The real picker's detail for an already-aborted signal. */
const PICKER_CANCELLED = "The picker was cancelled";

/**
 * Create a fresh {@linkcode PickerClient} mock. Every method rejects with the
 * not-configured error until a test resolves it: `mockResolvedValue(undefined)`
 * stands for a dismissed chooser, `mockResolvedValue(createMockFile(...))` for a pick or export,
 * and `pickMediaFiles` takes `mockResolvedValue([])` for a dismissed photo picker;
 * `persist`, `listRegistrations`, `restore`, and `forget` are asynchronous and take `mockResolvedValue`.
 * As the real picker does, an unconfigured `pickFile`, `pickFiles`, `pickMediaFile`,
 * `pickMediaFiles`, `pickDirectory` or `exportFile` rejects `cancelled` for an
 * already-aborted signal.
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
