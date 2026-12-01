import React from "react";
import { Platform, Text } from "react-native";

import { theme } from "../theme";

/** Shown by a driver screen whose scenario is scoped to the other platform. */
export function NotOnThisPlatform(): React.JSX.Element {
  return <Text style={theme.note}>This scenario has no {Platform.OS} target.</Text>;
}
