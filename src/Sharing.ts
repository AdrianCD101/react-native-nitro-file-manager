import { NitroModules } from "react-native-nitro-modules";

import { SharingClient } from "./SharingClient";
import type { Sharing as SharingSpec } from "./specs/Sharing.nitro";

/** Outbound file sharing through the system sheet. @see {@linkcode SharingClient} */
export const Sharing = SharingClient.fromNative(
  NitroModules.createHybridObject<SharingSpec>("Sharing"),
);
