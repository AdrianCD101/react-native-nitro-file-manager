import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { checksOf, dismissalChecks, summaryOf } from "./checks/SharingDismissalChecks";
import type { DismissalKind, DismissalRecord } from "./checks/SharingDismissalChecks";

type ButtonId = "dismissal-check-share-run" | "dismissal-check-followup-run";

const buttons: Array<[ButtonId, string, DismissalKind]> = [
  ["dismissal-check-share-run", "Share for dismissal · AS-3", "dismissal"],
  ["dismissal-check-followup-run", "Share follow-up · AS-3", "follow-up"],
];

/**
 * AS-3 dismissal driver. The owned `cache/dismissal/` fixture is prepared on mount and removed on
 * unmount. Each button fires one share without awaiting it; the request's rows update in place
 * once it settles, and the buttons stay disabled until every request is final.
 */
export function SharingDismissalChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<DismissalRecord>>(dismissalChecks.getRecords());
  const [fixture, setFixture] = useState("dismissal fixture: preparing");
  const [preparing, setPreparing] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = dismissalChecks.subscribe(() => {
      if (mounted.current) {
        setRecords(dismissalChecks.getRecords());
      }
    });

    void dismissalChecks
      .prepare()
      .then(
        (line) => {
          if (mounted.current) {
            setFixture(line);
          }
        },
        (cause: unknown) => {
          if (mounted.current) {
            setFixture(`dismissal fixture error: ${String(cause)}`);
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
      void dismissalChecks.cleanup();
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
            onPress={() => dismissalChecks.start(kind)}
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
      <Text testID="dismissal-check-fixture" selectable style={styles.log}>
        {fixture}
      </Text>
      <Text testID="dismissal-check-summary-all" selectable style={styles.log}>
        dismissal summary: {dismissalChecks.summaryAll()}
      </Text>
      {/* Header copy of the newest record, so a flow gates each request without reading a row. */}
      <Text testID="dismissal-check-latest" selectable style={styles.log}>
        {dismissalChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingDismissalChecks"
      title="AS-3 · Dismissal and Print"
      meta={preparing ? "working…" : pending ? "presenting…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Share for dismissal, then dismiss the sheet: an outside tap, or Print then Cancel (iOS);
        Back or a tap on the scrim (Android). Each must settle once as dismissed. Share follow-up
        must present again and settle on its own record, handed off or dismissed.
      </Text>
      {records.map((record) => {
        const prefix = `dismissal-check-${String(record.entry)}`;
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
            <Text testID={`${prefix}-progress-events`} selectable style={styles.detail}>
              {tag} progress events before settlement: {String(record.progressEvents)}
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
