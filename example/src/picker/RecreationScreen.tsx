import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { recreationPickChecks } from "./checks/PickerRecreationChecks";
import type { PickRecord } from "./checks/PickerRecreationChecks";

type ButtonId = "ap20-select-run" | "ap20-dismiss-run" | "ap20-abort-run" | "ap20-later-run";

const buttons: Array<[ButtonId, string]> = [
  ["ap20-select-run", "Pick, then select · AP-20"],
  ["ap20-dismiss-run", "Pick, then dismiss · AP-20"],
  ["ap20-abort-run", "Pick, abort in dismissal · AP-20"],
  ["ap20-later-run", "Later pick · AP-20"],
];

function rows(record: PickRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["bytes", record.bytes],
    ["unmounts while pending", String(record.unmountsWhilePending)],
    ["font scale at start", record.fontScaleAtStart],
    ["font scale at settlement", record.fontScaleAtSettlement],
    ["presentations", String(record.presentations)],
    ["abort", record.abortNotes],
    ["gate held after", String(record.gateHeldAfter)],
  ];
}

/**
 * AP-20 host recreation driver. Each button fires one real chooser pick without awaiting it, so
 * DocumentsUI stays up while the flow recreates the host Activity. The records live in the
 * driver module, which outlives this screen: recreation remounts React at Home and unmounts it.
 * Unmounting must not abort a pick, so this screen does not use `usePickerRunner`.
 */
export function PickerRecreationScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [fixture, setFixture] = useState<Array<string>>(["ap20 fixture: preparing"]);
  const [running, setRunning] = useState(true);
  const mounted = useRef(true);

  const refresh = () => {
    if (mounted.current) {
      setTick((tick) => tick + 1);
    }
  };

  const onRefresh = useEffectEvent(() => {
    refresh();
  });

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = recreationPickChecks.subscribe(() => onRefresh());
    recreationPickChecks.screenMounted();

    void (async () => {
      try {
        const lines = await recreationPickChecks.prepare();

        if (mounted.current) {
          setFixture(lines);
        }
      } catch (error) {
        if (mounted.current) {
          setFixture([`ap20 error: ${String(error)}`]);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }
    })();

    return () => {
      mounted.current = false;
      unsubscribe();
      recreationPickChecks.screenUnmounted();
      void recreationPickChecks.cleanup();
    };
  }, []);

  const actions: Record<ButtonId, () => void> = {
    "ap20-select-run": () => recreationPickChecks.runSelect(),
    "ap20-dismiss-run": () => recreationPickChecks.runDismiss(),
    "ap20-abort-run": () => recreationPickChecks.runAbort(),
    "ap20-later-run": () => recreationPickChecks.runLater(),
  };

  const pending = recreationPickChecks.hasPending();
  const disabled = running || pending;

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => actions[testID]()}
            style={({ pressed }) => [
              styles.button,
              disabled && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text testID="ap20-mounts" selectable style={styles.log}>
        {recreationPickChecks.mountLine()}
      </Text>
      <Text testID="ap20-summary-all" selectable style={styles.log}>
        ap20 summary: {recreationPickChecks.summaryAll(running)}
      </Text>
      <Text testID="ap20-latest" selectable style={styles.log}>
        {recreationPickChecks.latestLine()}
      </Text>
      <Text testID="ap20-hold" selectable style={styles.log}>
        {recreationPickChecks.holdLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="PickerRecreation"
      title="AP-20 · Host recreation"
      meta={running ? "working…" : pending ? "picking…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Start a pick, leave DocumentsUI up (Show roots, Harness, ap20-qa) and recreate the host
        Activity (Android: a font scale change). React remounts at Home; come back here. Then select
        or dismiss. Each request must settle once with its own outcome, present the chooser once and
        free the gate. Abort in dismissal: select the file, and the driver aborts the parked
        request, releases it and checks the gate.
      </Text>
      {fixture.map((line, index) => (
        <Text key={line} testID={`ap20-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="ap20-totals" selectable style={styles.log}>
        {recreationPickChecks.totalsLine()}
      </Text>
      {recreationPickChecks.getRecords().map((record) => {
        const prefix = `ap20-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {recreationPickChecks.summaryFor(record)}
            </Text>
            {rows(record).map(([field, value]) => (
              <Text key={field} testID={`${prefix}-${kebab(field)}`} selectable style={styles.log}>
                {tag} {field}: {value}
              </Text>
            ))}
          </View>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  record: { gap: 6, marginBottom: 12 },
  button: { ...theme.button, minHeight: 40, paddingVertical: 8, paddingHorizontal: 12 },
  summary: {
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 19,
    padding: 12,
    borderRadius: 8,
  },
  log: {
    color: colors.accent,
    backgroundColor: colors.background,
    fontSize: 12,
    lineHeight: 19,
    padding: 12,
    borderRadius: 8,
  },
});
