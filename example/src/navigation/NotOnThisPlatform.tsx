import React from "react";
import { Platform, Text } from "react-native";

import { theme } from "../theme";

export function NotOnThisPlatform(): React.JSX.Element {
  return <Text style={theme.note}>This scenario has no {Platform.OS} target.</Text>;
}
