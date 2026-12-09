import React from "react";

import { Stack } from "../navigation/stack";
import { SharingBackgroundChecksScreen } from "./SharingBackgroundChecksScreen";
import { SharingChooserActionChecksScreen } from "./SharingChooserActionChecksScreen";
import { SharingDismissalChecksScreen } from "./SharingDismissalChecksScreen";
import { SharingDuplicateChecksScreen } from "./SharingDuplicateChecksScreen";
import { SharingExcludedActivityChecksScreen } from "./SharingExcludedActivityChecksScreen";
import { SharingExclusionChecksScreen } from "./SharingExclusionChecksScreen";
import { SharingForeignGrantChecksScreen } from "./SharingForeignGrantChecksScreen";
import { SharingLifecycleChecksScreen } from "./SharingLifecycleChecksScreen";
import { SharingOpenChecksScreen } from "./SharingOpenChecksScreen";
import { SharingOpenExternalChecksScreen } from "./SharingOpenExternalChecksScreen";
import { SharingOpenViewerChecksScreen } from "./SharingOpenViewerChecksScreen";
import { SharingProgressChecksScreen } from "./SharingProgressChecksScreen";
import { SharingRecoveryChecksScreen } from "./SharingRecoveryChecksScreen";
import { SharingRecreationChecksScreen } from "./SharingRecreationChecksScreen";
import { SharingScreen } from "./SharingScreen";
import { SharingSourceChecksScreen } from "./SharingSourceChecksScreen";
import { SharingWindowChecksScreen } from "./SharingWindowChecksScreen";

/** The manual Sharing screen and the QA drivers used by kept flows. */
export function sharingScreens(): React.JSX.Element {
  return (
    <Stack.Group>
      <Stack.Screen name="Sharing" component={SharingScreen} />
      <Stack.Screen
        name="SharingOpenExternalChecks"
        component={SharingOpenExternalChecksScreen}
        options={{ title: "AS-18 external" }}
      />
      <Stack.Screen
        name="SharingBackgroundChecks"
        component={SharingBackgroundChecksScreen}
        options={{ title: "AS-14 background" }}
      />
      <Stack.Screen
        name="SharingForeignGrantChecks"
        component={SharingForeignGrantChecksScreen}
        options={{ title: "SH12 foreign grant" }}
      />
      <Stack.Screen
        name="SharingOpenChecks"
        component={SharingOpenChecksScreen}
        options={{ title: "AS-20" }}
      />
      <Stack.Screen
        name="SharingOpenViewerChecks"
        component={SharingOpenViewerChecksScreen}
        options={{ title: "AS-18 / AS-19" }}
      />
      <Stack.Screen
        name="SharingExclusionChecks"
        component={SharingExclusionChecksScreen}
        options={{ title: "AS-4 / AS-13" }}
      />
      <Stack.Screen
        name="SharingProgressChecks"
        component={SharingProgressChecksScreen}
        options={{ title: "AS-7 / AS-1" }}
      />
      <Stack.Screen
        name="SharingSourceChecks"
        component={SharingSourceChecksScreen}
        options={{ title: "AS-5" }}
      />
      <Stack.Screen
        name="SharingLifecycleChecks"
        component={SharingLifecycleChecksScreen}
        options={{ title: "AS-22" }}
      />
      <Stack.Screen
        name="SharingRecoveryChecks"
        component={SharingRecoveryChecksScreen}
        options={{ title: "AS-9" }}
      />
      <Stack.Screen
        name="SharingDuplicateChecks"
        component={SharingDuplicateChecksScreen}
        options={{ title: "AS-2" }}
      />
      <Stack.Screen
        name="SharingDismissalChecks"
        component={SharingDismissalChecksScreen}
        options={{ title: "AS-3" }}
      />
      <Stack.Screen
        name="SharingWindowChecks"
        component={SharingWindowChecksScreen}
        options={{ title: "SH7 / SH8 / SH10 / SH12" }}
      />
      <Stack.Screen
        name="SharingRecreationChecks"
        component={SharingRecreationChecksScreen}
        options={{ title: "SH13" }}
      />
      <Stack.Screen
        name="SharingChooserActionChecks"
        component={SharingChooserActionChecksScreen}
        options={{ title: "AS-12" }}
      />
      <Stack.Screen
        name="SharingExcludedActivityChecks"
        component={SharingExcludedActivityChecksScreen}
        options={{ title: "AS-23" }}
      />
    </Stack.Group>
  );
}
