import React from "react";

import { Stack } from "../navigation/stack";
import { ChooserAbortScreen } from "./ChooserAbortScreen";
import { ExportScreen } from "./ExportScreen";
import { ExternalProviderScreen } from "./ExternalProviderScreen";
import { GrantKillScreen } from "./GrantKillScreen";
import { ImportScreen } from "./ImportScreen";
import { InPlaceCopyScreen } from "./InPlaceCopyScreen";
import { MediaImportScreen } from "./MediaImportScreen";
import { MultiImportScreen } from "./MultiImportScreen";
import { PickersScreen } from "./PickersScreen";
import { ProcessDeathScreen } from "./ProcessDeathScreen";
import { PickerRecreationScreen } from "./RecreationScreen";

/**
 * The Picker module's screens: the manual Pickers screen, which links to each QA driver
 * screen below it. Called as a function inside the navigator, since a navigator accepts
 * only Screen/Group children.
 */
export function pickerScreens(): React.JSX.Element {
  return (
    <Stack.Group>
      <Stack.Screen
        name="PickerProcessDeath"
        component={ProcessDeathScreen}
        options={{ title: "C6" }}
      />
      <Stack.Screen
        name="PickerChooserAbort"
        component={ChooserAbortScreen}
        options={{ title: "C2" }}
      />
      <Stack.Screen
        name="PickerGrantKill"
        component={GrantKillScreen}
        options={{ title: "AP-13" }}
      />
      <Stack.Screen
        name="PickerRecreation"
        component={PickerRecreationScreen}
        options={{ title: "AP-20" }}
      />
      <Stack.Screen
        name="PickerExternalProvider"
        component={ExternalProviderScreen}
        options={{ title: "External" }}
      />
      <Stack.Screen name="Pickers" component={PickersScreen} />
      <Stack.Screen name="PickerImport" component={ImportScreen} options={{ title: "AP-2" }} />
      <Stack.Screen
        name="PickerMultiImport"
        component={MultiImportScreen}
        options={{ title: "AP-3" }}
      />
      <Stack.Screen name="PickerExport" component={ExportScreen} options={{ title: "AP-21" }} />
      <Stack.Screen
        name="PickerInPlaceCopy"
        component={InPlaceCopyScreen}
        options={{ title: "AP-23" }}
      />
      <Stack.Screen
        name="PickerMediaImport"
        component={MediaImportScreen}
        options={{ title: "AP-24" }}
      />
    </Stack.Group>
  );
}
