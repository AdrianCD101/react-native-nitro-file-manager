import React from "react";

import { Stack } from "../navigation/stack";
import { GalleryScreen } from "./GalleryScreen";
import { GalleryPermissionScreen } from "./screens/GalleryPermissionScreen";
import { GallerySourceScreen } from "./screens/GallerySourceScreen";

/** The manual Gallery screen and the permission/source drivers used by kept iOS flows. */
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
    </Stack.Group>
  );
}
