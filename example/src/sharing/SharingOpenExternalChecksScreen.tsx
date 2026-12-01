import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { SharingOpenExternalChecks } from "./checks/SharingOpenExternalChecks";
import type { OpenExternalRecord } from "./checks/SharingOpenExternalChecks";

const buttons = [
  [
    Platform.OS === "android" ? "Pick provider folder" : "Pick Preview folder",
    "open-ext-pick-folder",
  ],
  ["Pick and open", "open-ext-open"],
  ["Check after return", "open-ext-check"],
  ["Clean up", "open-ext-cleanup"],
] as const;

type ButtonID = (typeof buttons)[number][1];

const ANDROID = Platform.OS === "android";

/**
 * AS-18 external source: a real Files pick of another app's file opened in Preview (iOS), or a
 * real DocumentsUI pick under internal storage opened in the sole image viewer (Android).
 */
export function SharingOpenExternalChecksScreen(): React.JSX.Element {
  const [driver] = useState(() => new SharingOpenExternalChecks());
  const [status, setStatus] = useState("open-ext preparing");
  const [latest, setLatest] = useState("none");
  const [records, setRecords] = useState<Array<OpenExternalRecord>>([]);
  const [isRunning, setIsRunning] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);

  const perform = async (action: () => Promise<string>, isStatus = false) => {
    if (running.current) {
      return;
    }

    running.current = true;
    setIsRunning(true);

    try {
      const result = await action().catch((cause: unknown) => `failed: ${String(cause)}`);

      if (!mounted.current) {
        return;
      }

      if (isStatus) {
        setStatus(result);
      } else {
        setLatest(result);
      }

      setRecords([...driver.records]);
    } finally {
      running.current = false;

      if (mounted.current) {
        setIsRunning(false);
      }
    }
  };

  const prepare = useEffectEvent(() => {
    void perform(() => driver.prepare(), true);
  });

  useEffect(() => {
    mounted.current = true;
    prepare();

    return () => {
      mounted.current = false;
    };
  }, []);

  const actions: Record<ButtonID, () => Promise<string>> = {
    "open-ext-pick-folder": () => driver.pickFolder(),
    "open-ext-open": () => driver.pickAndOpen(),
    "open-ext-check": () => driver.checkAfterReturn(),
    "open-ext-cleanup": () => driver.cleanup(),
  };

  const summaryAll = isRunning
    ? "pending"
    : records.length === 0
      ? "none"
      : records.every((record) => record.summary === "ok")
        ? "ok"
        : "fail";

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([title, id]) => (
          <ActionButton
            key={id}
            title={title}
            testID={id}
            disabled={isRunning}
            onPress={() => {
              void perform(actions[id]);
            }}
          />
        ))}
      </View>
      <Text testID="open-ext-status" style={theme.note}>
        {status}
      </Text>
      <Text testID="open-ext-latest" style={theme.note}>
        open-ext latest: {latest}
      </Text>
      <Text testID="open-ext-summary-all" style={theme.note}>
        open-ext summary all: {summaryAll}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingOpenExternalChecks"
      title="Open an external file"
      meta={isRunning ? "working…" : "fixture owned"}
      description={
        ANDROID
          ? "Seeded Download folder through DocumentsUI, then Sharing.openWith in the image viewer."
          : "Preview's folder through Files, then Sharing.openWith in Preview."
      }
      header={header}
    >
      <Text style={theme.note}>
        {ANDROID
          ? "Folder: Show roots › internal storage › Download › nfm-ext-provider › Use this folder › Allow. Then pick nfm-as18-external.png, let the viewer show it, press Back and check."
          : "Folder: Browse › On My iPhone › Preview › Open. Then pick nfm-as18-external.png, choose Preview, close it with Back, return here and check."}
      </Text>
      {records.map((record) => (
        <View key={record.name}>
          <Text testID={`open-ext-${record.name}-summary`} style={theme.note}>
            open-ext {record.name} summary: {record.summary}
          </Text>
          {record.checks.map((row) => (
            <Text key={`${record.name}-${row.label}`} selectable style={theme.note}>
              open-ext {record.name} {row.label}: {row.value}
              {row.ok === false ? "  (FAIL)" : ""}
            </Text>
          ))}
        </View>
      ))}
    </Screen>
  );
}
