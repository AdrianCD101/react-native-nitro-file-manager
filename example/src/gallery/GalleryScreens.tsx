import React from "react";

import { Stack } from "../navigation/stack";
import { GalleryScreen } from "./GalleryScreen";
import { GalleryAlbumScreen } from "./screens/GalleryAlbumScreen";
import { GalleryPermissionScreen } from "./screens/GalleryPermissionScreen";
import { GallerySourceScreen } from "./screens/GallerySourceScreen";

export function galleryScreens(): React.JSX.Element {
  return (
    <Stack.Group>
      <Stack.Screen name="Gallery" component={GalleryScreen} />
      <Stack.Screen
        name="GalleryPermission"
        component={GalleryPermissionScreen}
        options={{ title: "AG-3" }}
      />
      <Stack.Screen
        name="GallerySource"
        component={GallerySourceScreen}
        options={{ title: "AG-7" }}
      />
      <Stack.Screen
        name="GalleryAlbum"
        component={GalleryAlbumScreen}
        options={{ title: "AG-9" }}
      />
    </Stack.Group>
  );
}
