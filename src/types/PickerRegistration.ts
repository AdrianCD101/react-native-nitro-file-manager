/** A committed picker registration, discoverable even when its source is unavailable. */
export interface PickerRegistration {
  /** Opaque token accepted by `Picker.restore` and `Picker.forget`. */
  readonly token: string;
  /** Basename captured by `persist`; `undefined` for registrations saved by older versions. */
  readonly basename: string | undefined;
  /** Whether the registered entry is a directory. */
  readonly isDirectory: boolean;
}
