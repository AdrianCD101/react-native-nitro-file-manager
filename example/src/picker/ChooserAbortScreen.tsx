import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { abortSummary, PickerChooserAbortChecks } from "./checks/PickerChooserAbortChecks";

type ButtonID = "c2-start" | "c2-release" | "c2-followup" | "c2-cleanup";

const buttons: Array<[ButtonID, string]> = [
  ["c2-start", "Pick and abort · C2"],
  ["c2-release", "Release late result · C2"],
  ["c2-followup", "Pick fresh copy · C2"],
  ["c2-cleanup", "Clean up · C2"],
];

/** Sticky controls and verdicts keep C2 evidence visible after each system UI round trip. */
export function ChooserAbortScreen(): React.JSX.Element {
  const [checks] = useState(() => new PickerChooserAbortChecks());
  const [, setTick] = useState(0);
  const [working, setWorking] = useState(true);
  const [error, setError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = checks.subscribe(() => {
      if (mounted.current) {
        setTick((tick) => tick + 1);
      }
    });

    void checks
      .prepare()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(String(cause));
        }
      })
      .finally(() => {
        if (mounted.current) {
          setWorking(false);
        }
      });

    return () => {
      mounted.current = false;
      unsubscribe();
      void checks.cleanup();
    };
  }, [checks]);

  const run = (action: () => Promise<void>) => {
    setWorking(true);
    setError("");
    void action()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(String(cause));
        }
      })
      .finally(() => {
        if (mounted.current) {
          setWorking(false);
        }
      });
  };

  const actions: Record<ButtonID, () => void> = {
    "c2-start": () => checks.start(),
    "c2-release": () => run(() => checks.release()),
    "c2-followup": () => run(() => checks.followup()),
    "c2-cleanup": () => run(() => checks.cleanup()),
  };

  return (
    <Screen
      route="PickerChooserAbort"
      title="C2 · Abort under chooser"
      meta={working ? "working…" : "fixture owned"}
      header={
        <>
          <View style={theme.buttonGrid}>
            {buttons.map(([id, label]) => (
              <Pressable
                key={id}
                testID={id}
                accessibilityRole="button"
                disabled={working}
                accessibilityState={{ disabled: working }}
                onPress={() => actions[id]()}
                style={({ pressed }) => [
                  theme.button,
                  working && theme.buttonDisabled,
                  pressed && theme.buttonPressed,
                ]}
              >
                <Text style={theme.buttonText}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Text testID="c2-phase" style={styles.line}>
            {checks.phaseLine()}
          </Text>
          <Text testID="c2-latest" style={styles.line}>
            {checks.latestLine()}
          </Text>
          {error !== "" && (
            <Text testID="c2-error" style={styles.line}>
              {error}
            </Text>
          )}
        </>
      }
    >
      <Text style={theme.note}>
        Pick and abort, then keep the chooser open for at least 12 seconds. Select c2-report.txt
        after the abort. Release the late result, pick a fresh copy, then clean up.
      </Text>
      {checks.getRecords().map((record) => (
        <View key={record.step} style={styles.record}>
          <Text testID={`c2-${record.step}-summary`} style={styles.line}>
            {record.step} summary: {abortSummary(record)}
          </Text>
          {record.rows.map(([field, value]) => (
            <Text key={field} style={styles.line}>
              {record.step} {field}: {value}
            </Text>
          ))}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { color: colors.accent, fontSize: 12, lineHeight: 19, paddingVertical: 4 },
  record: { gap: 4, marginBottom: 12 },
});
