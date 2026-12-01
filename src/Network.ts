import { NitroModules } from "react-native-nitro-modules";

import { NetworkClient } from "./NetworkClient";
import type { Network as NetworkSpec } from "./specs/Network.nitro";

/** Downloads and uploads over plain HTTP. @see {@linkcode NetworkClient} */
export const Network = NetworkClient.fromNative(
  NitroModules.createHybridObject<NetworkSpec>("Network"),
);
