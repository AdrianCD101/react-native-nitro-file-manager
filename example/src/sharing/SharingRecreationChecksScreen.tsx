import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { recreationChecks, summaryOf } from "./checks/SharingRecreationChecks";
import type { RecreationRecord } from "./checks/SharingRecreationChecks";

type ButtonId =
  | "recreate-check-share-run"
  | "recreate-check-open-run"
  | "recreate-check-followup-run"
  | "recreate-check-gate-run";

const buttons: Array<[ButtonId, string]> = [
  ["recreate-check-share-run", "Share and leave up · SH13"],
  ["recreate-check-open-run", "Open and leave up · SH13"],
  ["recreate-check-followup-run", "Follow-up share · SH13"],
  ["recreate-check-gate-run", "Recheck gate · SH13"],
];

function rows(record: RecreationRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["activity", record.activity],
    ["late progress events", String(record.lateProgressEvents)],
    ["unmounts while pending", String(record.unmountsWhilePending)],
    ["font scale at start", record.fontScaleAtStart],
    ["font scale at settlement", record.fontScaleAtSettlement],
    ["presentation held after", String(record.presentationHeldAfter)],
    ["source intact", String(record.sourceIntact)],
  ];
}

/**
 * SH13 / AS-22 host recreation driver. Each button fires one request without awaiting it, so the
 * chooser stays up while the flow recreates the host Activity. The records live in the driver
 * module, which outlives this screen: recreation remounts React at Home and unmounts this screen.
 */
export function SharingRecreationChecksScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [fixture, setFixture] = useState<Array<string>>(["recreate fixture: preparing"]);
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
    const unsubscribe = recreationChecks.subscribe(() => onRefresh());
    recreationChecks.screenMounted();

    void (async () => {
      try {
        const lines = await recreationChecks.prepare();

        if (mounted.current) {
          setFixture(lines);
        }
      } catch (error) {
        if (mounted.current) {
          setFixture([`recreate error: ${String(error)}`]);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }
    })();

    return () => {
      mounted.current = false;
      unsubscribe();
      recreationChecks.screenUnmounted();
      void recreationChecks.cleanup();
    };
  }, []);

  const actions: Record<ButtonId, () => void> = {
    "recreate-check-share-run": () => recreationChecks.runShare(),
    "recreate-check-open-run": () => recreationChecks.runOpen(),
    "recreate-check-followup-run": () => recreationChecks.runFollowup(),
    "recreate-check-gate-run": () => {
      setRunning(true);
      void recreationChecks.recheckPresentation().finally(() => {
        if (mounted.current) {
          setRunning(false);
        }
      });
    },
  };

  const pending = recreationChecks.hasPending();
  const disabled = running || pending;
  const records = recreationChecks.getRecords();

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
      <Text testID="recreate-check-mounts" selectable style={styles.log}>
        {recreationChecks.mountLine()}
      </Text>
      <Text testID="recreate-check-summary-all" selectable style={styles.log}>
        recreate summary: {recreationChecks.summaryAll(running)}
      </Text>
      <Text testID="recreate-check-latest" selectable style={styles.log}>
        {recreationChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingRecreationChecks"
      title="SH13 · Host recreation"
      meta={running ? "working…" : pending ? "presenting…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Share or open, leave the chooser up, and recreate the host Activity (Android: a font scale
        change). React remounts at Home; come back to this screen. Each request must settle once
        with its own outcome, the source must stay intact and the gate must free after the chooser
        is dismissed or a viewer is picked.
      </Text>
      {fixture.map((line, index) => (
        <Text key={line} testID={`recreate-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="recreate-check-totals" selectable style={styles.log}>
        {recreationChecks.totalsLine()}
      </Text>
      {recreationChecks.getRechecks().map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`recreate-check-gate-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          gate/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {records.map((record) => {
        const prefix = `recreate-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {summaryOf(record)}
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
