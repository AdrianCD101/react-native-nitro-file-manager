import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, ScrollView, Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { PickerExternalProviderDriver } from "./checks/PickerExternalProviderDriver";
import type { ExternalRecord } from "./checks/PickerExternalProviderDriver";
import { usePickerRunner } from "./usePickerRunner";

const buttons = [
  ["Start new run", "ext-reset"],
  [Platform.OS === "android" ? "Pick provider folder" : "Pick Preview folder", "ext-pick-folder"],
  ["Copy: mode omitted", "ext-pick-copy-omitted"],
  ["Copy: mode copy", "ext-pick-copy-explicit"],
  ["Open two files", "ext-pick-open-multi"],
  ["Open and persist", "ext-pick-open"],
  ["Restore after kill", "ext-restore"],
  ["Forget with holders", "ext-holders"],
  ["Clean up", "ext-cleanup"],
  // Android only: the AP-14 deletion half, split from Forget with holders (see the driver).
  ["Delete source", "ext-delete"],
  ["Forget mid-read", "ext-mid-read"],
] as const;

type ButtonID = (typeof buttons)[number][1];

const shownButtons = buttons.filter(
  ([, id]) =>
    (id !== "ext-delete" || Platform.OS === "android") &&
    (id !== "ext-mid-read" || Platform.OS === "ios"),
);

const ANDROID = Platform.OS === "android";

/**
 * External-provider driver (AP-2, AP-5, AP-7, AP-11, AP-13, AP-14, AP-15, L3, AL-3): Preview's
 * folder through Files on iOS, the seeded `Download/nfm-ext-provider/` of the system
 * ExternalStorageProvider through DocumentsUI on Android. The ledger survives the flow's
 * `launch:` kill; unmount cleanup only runs when a person navigates back.
 */
export function ExternalProviderScreen(): React.JSX.Element {
  const [driver] = useState(() => new PickerExternalProviderDriver());
  const [status, setStatus] = useState("ext preparing");
  const [latest, setLatest] = useState("none");
  const [records, setRecords] = useState<Array<ExternalRecord>>([]);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const { run, pick, mounted, isRunning } = usePickerRunner();

  const perform = (action: () => Promise<string>, isStatus = false) =>
    run("ext", async () => {
      const operation = action();
      pending.current = operation;
      const result = await operation.catch((cause: unknown) => `failed: ${String(cause)}`);

      if (mounted.current) {
        if (isStatus) {
          setStatus(result);
        } else {
          setLatest(result);
        }

        setRecords([...driver.records]);
      }

      return [result];
    });

  const prepare = useEffectEvent(() => {
    void perform(() => driver.prepare(), true);
  });

  useEffect(() => {
    prepare();

    return () => {
      void pending.current
        .catch(() => undefined)
        .then(() => driver.unmount())
        .catch((cause: unknown) => console.warn("External provider unmount cleanup failed", cause));
    };
  }, [driver]);

  const actions: Record<ButtonID, () => Promise<string>> = {
    "ext-reset": () => driver.reset(),
    "ext-pick-folder": () => driver.pickFolder(pick),
    "ext-pick-copy-omitted": () => driver.pickCopy(pick, false),
    "ext-pick-copy-explicit": () => driver.pickCopy(pick, true),
    "ext-pick-open-multi": () => driver.pickOpenMulti(pick),
    "ext-pick-open": () => driver.pickOpenAndPersist(pick),
    "ext-restore": () => driver.restoreAfterKill(),
    "ext-holders": () => driver.forgetWithHolders(),
    "ext-cleanup": () => driver.cleanup(),
    "ext-delete": () => driver.deleteSource(),
    "ext-mid-read": () => driver.forgetDuringRead(),
  };

  const summaryAll = isRunning
    ? "pending"
    : records.length === 0
      ? "none"
      : records.every((record) => record.summary === "ok")
        ? "ok"
        : "fail";

  // The buttons scroll inside the sticky header when it is taller than the screen (font scale
  // 1.5 on the POCO F2 Pro phone), so the status, latest and summary lines below stay visible.
  // When the header fits, the scroller does not move and the layout is as before.
  const header = (
    <>
      <ScrollView
        testID="ext-actions"
        style={{ flexGrow: 0, flexShrink: 1 }}
        nestedScrollEnabled
        // No fading scroll bar: it would move pixels while a flow waits for the screen to settle.
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={theme.buttonGrid}>
          {shownButtons.map(([title, id]) => (
            <ActionButton
              key={id}
              title={title}
              testID={id}
              disabled={isRunning}
              onPress={() => perform(actions[id])}
            />
          ))}
        </View>
        {/* End marker: a flow scrolls to it to bring the last row of buttons fully on screen. */}
        <View testID="ext-actions-end" collapsable={false} style={{ height: 1 }} />
      </ScrollView>
      <Text testID="ext-status" style={theme.note}>
        {status}
      </Text>
      <Text testID="ext-latest" style={theme.note}>
        ext latest: {latest}
      </Text>
      <Text testID="ext-summary-all" style={theme.note}>
        ext summary all: {summaryAll}
      </Text>
    </>
  );

  return (
    <Screen
      route="PickerExternalProvider"
      title={ANDROID ? "External provider (internal storage)" : "External provider (Preview)"}
      meta={isRunning ? "working…" : "fixture owned"}
      description={
        ANDROID
          ? "Seeded Download folder through DocumentsUI; ledger survives a kill."
          : "Preview folder through Files; ledger survives a kill."
      }
      header={header}
    >
      <Text style={theme.note}>
        {ANDROID
          ? "Folder: Show roots › internal storage › Download › nfm-ext-provider › Use this folder › Allow. Copy picks: common.png. Open picks: the nfm-ext files. Kill between Open and persist and Restore after kill."
          : "Folder: Browse › On My iPhone › Preview › Open. Copy picks: common.png. Open picks: the nfm-ext files. Kill between Open and persist and Restore after kill."}
      </Text>
      {records.map((record) => (
        <View key={record.name}>
          <Text testID={`ext-${record.name}-summary`} style={theme.note}>
            ext {record.name} summary: {record.summary}
          </Text>
          {record.checks.map((row) => (
            <Text key={`${record.name}-${row.label}`} selectable style={theme.note}>
              ext {record.name} {row.label}: {row.value}
              {row.ok === false ? "  (FAIL)" : ""}
            </Text>
          ))}
        </View>
      ))}
    </Screen>
  );
}
