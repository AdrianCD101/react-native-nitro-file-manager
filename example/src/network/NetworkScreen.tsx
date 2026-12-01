import React from "react";
import { Text } from "react-native";
import { Network } from "react-native-nitro-file-manager";

import { NavLinks } from "../navigation/NavLinks";
import { networkTestRoutes } from "../navigation/routes";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";

/** The Network module screen: what this device supports, and the links to its QA drivers. */
export function NetworkScreen(): React.JSX.Element {
  return (
    <Screen route="Network" title="Network">
      <Text testID="network-background-support" style={theme.note}>
        Background downloads: {Network.supportsBackgroundDownloads ? "supported" : "not supported"}
      </Text>
      <Text testID="network-background-upload-support" style={theme.note}>
        Background uploads: {Network.supportsBackgroundUploads ? "supported" : "not supported"}
      </Text>
      <NavLinks title="QA driver screens" routes={networkTestRoutes} />
    </Screen>
  );
}
