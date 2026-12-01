import React from "react";
import { Platform } from "react-native";

import { Screen } from "../../navigation/Screen";
import { GalleryBackendSection } from "../sections/GalleryBackendSection";
import { GallerySourceLifetimeSection } from "../sections/GallerySourceLifetimeSection";

export function GallerySourceScreen(): React.JSX.Element {
  return (
    <Screen route="GallerySource" title="AG-7 · Source backends">
      {Platform.OS === "android" ? <GalleryBackendSection /> : <GallerySourceLifetimeSection />}
    </Screen>
  );
}
