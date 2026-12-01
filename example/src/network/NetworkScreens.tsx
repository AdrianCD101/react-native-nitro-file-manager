import React from "react";

import { Stack } from "../navigation/stack";
import { BackgroundDownloadScreen } from "./BackgroundDownloadScreen";
import { BackgroundUploadScreen } from "./BackgroundUploadScreen";
import { NetworkScreen } from "./NetworkScreen";

/** The Network module's screens: the module screen, which links to each QA driver below it. */
export function networkScreens(): React.JSX.Element {
  return (
    <Stack.Group>
      <Stack.Screen name="Network" component={NetworkScreen} />
      <Stack.Screen
        name="NetworkBackgroundDownload"
        component={BackgroundDownloadScreen}
        options={{ title: "AN-1" }}
      />
      <Stack.Screen
        name="NetworkBackgroundUpload"
        component={BackgroundUploadScreen}
        options={{ title: "AN-2" }}
      />
    </Stack.Group>
  );
}
