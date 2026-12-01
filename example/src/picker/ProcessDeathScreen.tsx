import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { processDeathChecks } from "./checks/PickerProcessDeathChecks";

const controls = [
  ["reset", "Start new run", () => processDeathChecks.reset()],
  ["holder", "Import holder", () => processDeathChecks.importHolder()],
  ["held", "Hold import", () => processDeathChecks.holdImport()],
  ["inspect", "Inspect after kill", () => processDeathChecks.inspectAfterKill()],
  ["recovery", "Import and recover", () => processDeathChecks.recoverByImport()],
  ["cleanup", "Clean up", () => processDeathChecks.cleanup()],
] as const;

/** C6 controls stay fixed; only diagnostic details scroll. */
export function ProcessDeathScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [working, setWorking] = useState(true);
  const [error, setError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = processDeathChecks.subscribe(() => {
      if (mounted.current) {
        setTick((tick) => tick + 1);
      }
    });

    void processDeathChecks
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
      void processDeathChecks.cleanupUnlessWaiting();
    };
  }, []);

  const run = (action: () => Promise<void>) => {
    setWorking(true);
    setError("");
    void action()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (mounted.current) {
          setWorking(false);
        }
      });
  };

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {controls.map(([id, label, action]) => (
          <Pressable
            key={id}
            testID={`c6-${id}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: working }}
            disabled={working}
            onPress={() => run(action)}
            style={({ pressed }) => [
              styles.button,
              working && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text testID="c6-ledger" selectable style={styles.row}>
        {processDeathChecks.ledgerLine()}
      </Text>
      <Text testID="c6-hold" selectable style={styles.row}>
        {processDeathChecks.holdLine()}
      </Text>
      <Text testID="c6-latest" selectable style={styles.row}>
        {processDeathChecks.latestLine()}
      </Text>
      {error !== "" && (
        <Text testID="c6-error" selectable style={styles.row}>
          c6 error: {error}
        </Text>
      )}
    </>
  );

  return (
    <Screen
      route="PickerProcessDeath"
      title="C6 · Process death"
      meta={working ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Import the holder, then hold a second import before publication. Kill and relaunch the app,
        reopen this screen, inspect the abandoned staging, then import again to exercise recovery.
        Both platforms select the owned c6-report.txt fixture through their scripted selection
        seams. The native import and process kill are real.
      </Text>
      {processDeathChecks.getRecords().map((record, index) => (
        <View key={`${record.step}-${index}`} style={styles.record}>
          <Text selectable style={styles.row}>
            {record.step} summary: {record.summary}
          </Text>
          {record.rows.map(([field, value]) => (
            <Text key={field} selectable style={styles.row}>
              {record.step} {field}: {value}
            </Text>
          ))}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  button: { ...theme.button, minHeight: 44, paddingVertical: 8, paddingHorizontal: 12 },
  row: {
    color: colors.accent,
    backgroundColor: colors.background,
    fontSize: 12,
    lineHeight: 19,
    padding: 8,
    borderRadius: 8,
  },
  record: { gap: 6, marginBottom: 12 },
});
