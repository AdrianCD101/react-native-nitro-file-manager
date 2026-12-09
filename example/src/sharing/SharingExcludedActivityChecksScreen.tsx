import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import {
  checksOf,
  excludedActivityChecks,
  summaryOf,
} from "./checks/SharingExcludedActivityChecks";
import type {
  ExcludedActivityKind,
  ExcludedActivityRecord,
} from "./checks/SharingExcludedActivityChecks";

type ButtonId = "excluded-check-baseline-run" | "excluded-check-excluded-run";

const buttons: Array<[ButtonId, string, ExcludedActivityKind]> = [
  ["excluded-check-baseline-run", "Share, nothing excluded · AS-23", "baseline"],
  ["excluded-check-excluded-run", "Share, Print excluded · AS-23", "excluded"],
];

/**
 * AS-23 excluded-activity driver. The owned `cache/excluded-activities/` fixture is prepared on
 * mount and removed on unmount. Each button fires one share without awaiting it; the flow reads
 * the sheet's actions, then closes it.
 */
export function SharingExcludedActivityChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<ExcludedActivityRecord>>(
    excludedActivityChecks.getRecords(),
  );

  const [fixture, setFixture] = useState("excluded fixture: preparing");
  const [preparing, setPreparing] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = excludedActivityChecks.subscribe(() => {
      if (mounted.current) {
        setRecords(excludedActivityChecks.getRecords());
      }
    });

    void excludedActivityChecks
      .prepare()
      .then(
        (line) => {
          if (mounted.current) {
            setFixture(line);
          }
        },
        (cause: unknown) => {
          if (mounted.current) {
            setFixture(`excluded fixture error: ${String(cause)}`);
          }
        },
      )
      .finally(() => {
        if (mounted.current) {
          setPreparing(false);
        }
      });

    return () => {
      mounted.current = false;
      unsubscribe();
      void excludedActivityChecks.cleanup();
    };
  }, []);

  const pending = records.some((record) => !record.final);
  const busy = preparing || pending;

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label, kind]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => excludedActivityChecks.start(kind)}
            style={({ pressed }) => [
              styles.button,
              busy && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text testID="excluded-check-fixture" selectable style={styles.log}>
        {fixture}
      </Text>
      <Text testID="excluded-check-summary-all" selectable style={styles.log}>
        excluded summary: {excludedActivityChecks.summaryAll()}
      </Text>
      <Text testID="excluded-check-latest" selectable style={styles.log}>
        {excludedActivityChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingExcludedActivityChecks"
      title="AS-23 · Excluded share activities"
      meta={preparing ? "working…" : pending ? "presenting…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        iOS: share with nothing excluded and see Print in the sheet, then share with Print excluded
        and see it gone. Close each sheet without choosing an action; each request must settle as
        dismissed with the gate released. Android ignores the exclusion.
      </Text>
      {records.map((record) => {
        const prefix = `excluded-check-${String(record.entry)}`;
        const tag = `${String(record.entry)}/${record.kind}`;

        return (
          <View key={record.entry} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {summaryOf(record)}
            </Text>
            {checksOf(record).map((check) => (
              <Text
                key={check.field}
                testID={`${prefix}-${kebab(check.field)}`}
                selectable
                style={styles.log}
              >
                {tag} {check.field}: {check.actual}
                {!record.final || check.actual === check.expected
                  ? ""
                  : ` (expected ${check.expected})`}
              </Text>
            ))}
            <Text testID={`${prefix}-activity-seen`} selectable style={styles.detail}>
              {tag} activity seen: {record.activity}
            </Text>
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
  detail: { color: colors.muted, fontSize: 11, lineHeight: 17 },
});
