import { NitroModules } from "react-native-nitro-modules";

import { PickerClient } from "./PickerClient";
import type { Picker as PickerSpec } from "./specs/Picker.nitro";

/**
 * The picker root: the system document chooser for files and directories.
 * @see {@linkcode PickerClient}
 */
export const Picker = PickerClient.fromNative(
  NitroModules.createHybridObject<PickerSpec>("Picker"),
);
