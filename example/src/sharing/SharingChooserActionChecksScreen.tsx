import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { checksOf, chooserActionChecks, summaryOf } from "./checks/SharingChooserActionChecks";
import type { ChooserKind, ChooserRecord } from "./checks/SharingChooserActionChecks";

type ButtonId = "chooser-check-text-run" | "chooser-check-image-run";

const buttons: Array<[ButtonId, string, ChooserKind]> = [
  ["chooser-check-text-run", "Share text · AS-12", "text"],
  ["chooser-check-image-run", "Share image · AS-12", "image"],
];

/**
 * AS-12 chooser-action driver. The owned `cache/chooser-actions/` fixtures are prepared on mount
 * and removed on unmount. Each button fires one share without awaiting it; the flow then picks a
 * chooser action or target.
 */
export function SharingChooserActionChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<ChooserRecord>>(chooserActionChecks.getRecords());
  const [fixture, setFixture] = useState("chooser fixtures: preparing");
  const [preparing, setPreparing] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = chooserActionChecks.subscribe(() => {
      if (mounted.current) {
        setRecords(chooserActionChecks.getRecords());
      }
    });

    void chooserActionChecks
      .prepare()
      .then(
        (line) => {
          if (mounted.current) {
            setFixture(line);
          }
        },
        (cause: unknown) => {
          if (mounted.current) {
            setFixture(`chooser fixtures error: ${String(cause)}`);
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
      void chooserActionChecks.cleanup();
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
            onPress={() => chooserActionChecks.start(kind)}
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
      <Text testID="chooser-check-fixture" selectable style={styles.log}>
        {fixture}
      </Text>
      <Text testID="chooser-check-summary-all" selectable style={styles.log}>
        chooser summary: {chooserActionChecks.summaryAll()}
      </Text>
      <Text testID="chooser-check-latest" selectable style={styles.log}>
        {chooserActionChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingChooserActionChecks"
      title="AS-12 · Chooser actions"
      meta={preparing ? "working…" : pending ? "presenting…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Share text, then back out of the chooser (dismissed). Share an image, then use the
        chooser&apos;s Edit action (handed off). Each request must settle once with the gate
        released and the source intact.
      </Text>
      {records.map((record) => {
        const prefix = `chooser-check-${String(record.entry)}`;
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
    marginBottom: 6,
  },
  detail: { color: colors.muted, fontSize: 11, lineHeight: 17 },
});
