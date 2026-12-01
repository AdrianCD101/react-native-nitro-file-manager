import React from "react";
import { Platform } from "react-native";

import { NotOnThisPlatform } from "../../navigation/NotOnThisPlatform";
import { Screen } from "../../navigation/Screen";
import { GalleryPermissionSection } from "../sections/GalleryPermissionSection";

export function GalleryPermissionScreen(): React.JSX.Element {
  return (
    <Screen route="GalleryPermission" title="AG-3 · Photos permission paths">
      {Platform.OS === "ios" ? <GalleryPermissionSection /> : <NotOnThisPlatform />}
    </Screen>
  );
}
