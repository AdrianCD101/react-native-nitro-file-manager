import type { PickerClient } from "../PickerClient";
import { mockAsync } from "./mockMethod";

/**
 * Create a fresh {@linkcode PickerClient} mock. Every method rejects with the
 * not-configured error until a test resolves it: `mockResolvedValue(undefined)`
 * stands for a dismissed chooser, `mockResolvedValue(createMockFile(...))` for a pick or export;
 * `persist`, `listRegistrations`, `restore`, and `forget` are asynchronous and take `mockResolvedValue`.
 */
export function createMockPicker(): jest.Mocked<PickerClient> {
  return {
    pickFile: mockAsync<PickerClient["pickFile"]>("Picker.pickFile"),
    pickFiles: mockAsync<PickerClient["pickFiles"]>("Picker.pickFiles"),
    pickDirectory: mockAsync<PickerClient["pickDirectory"]>("Picker.pickDirectory"),
    exportFile: mockAsync<PickerClient["exportFile"]>("Picker.exportFile"),
    persist: mockAsync<PickerClient["persist"]>("Picker.persist"),
    listRegistrations: mockAsync<PickerClient["listRegistrations"]>("Picker.listRegistrations"),
    restore: mockAsync<PickerClient["restore"]>("Picker.restore"),
    forget: mockAsync<PickerClient["forget"]>("Picker.forget"),
  };
}

/** Jest replacement for the picker root; use {@linkcode createMockPicker} to restore defaults. */
export const Picker = createMockPicker();
