import React from "react";
import { Platform } from "react-native";

import { NotOnThisPlatform } from "../../navigation/NotOnThisPlatform";
import { Screen } from "../../navigation/Screen";
import { GalleryAlbumSection } from "../sections/GalleryAlbumSection";

export function GalleryAlbumScreen(): React.JSX.Element {
  return (
    <Screen route="GalleryAlbum" title="AG-9 · Photos albums">
      {Platform.OS === "ios" ? <GalleryAlbumSection /> : <NotOnThisPlatform />}
    </Screen>
  );
}
