import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { openChecks } from "./checks/SharingOpenChecks";
import type {
  OpenCheckKind,
  OpenCheckRecord,
  PresentationRecheck,
} from "./checks/SharingOpenChecks";

const buttons = [
  ["open-check-nohandler-run", "Open check: no handler (zip)"],
  ["open-check-recovery-run", "Open check: recovery (html)"],
  ["open-check-presentation-run", "Recheck presentation"],
  ["open-check-cleanup", "Clean up AS-20"],
] as const;

/**
 * AS-20 driver. The owned as20 fixtures are prepared when the screen mounts and the ready rows
 * render for the flow to await. Clean up stays a button because its rows are contract evidence
 * (the flow asserts `as20 cleanup done: true`).
 */
export function SharingOpenChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<OpenCheckRecord>>([]);
  const [fixture, setFixture] = useState<Array<string>>(["as20 fixtures: preparing"]);
  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>([]);
  const [running, setRunning] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);

    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setFixture([`as20 error: ${String(error)}`]);
      }
    } finally {
      inFlight.current = false;

      if (mounted.current) {
        setRunning(false);
      }
    }
  };

  const runFixture = (action: () => Promise<Array<string>>) =>
    run(async () => {
      const lines = await action();

      if (mounted.current) {
        setFixture(lines);
      }
    });

  const runCheck = (kind: OpenCheckKind) =>
    run(async () => {
      await openChecks.run(kind);

      if (mounted.current) {
        setRecords(openChecks.getRecords());
      }
    });

  const prepare = useEffectEvent(() => {
    void runFixture(() => openChecks.prepare());
  });

  useEffect(() => {
    prepare();
  }, []);

  const actions = {
    "open-check-nohandler-run": () => runCheck("nohandler"),
    "open-check-recovery-run": () => runCheck("recovery"),
    "open-check-presentation-run": () =>
      run(async () => {
        await openChecks.recheckPresentation();

        if (mounted.current) {
          setRechecks(openChecks.getRechecks());
        }
      }),
    "open-check-cleanup": () => runFixture(() => openChecks.cleanup()),
  };

  return (
    <Screen route="SharingOpenChecks" title="AS-20 · Open with, no handler">
      <Text style={theme.note}>
        Open the empty ZIP (no installed handler on the controlled target; expect noHandler with
        nothing presented and no held reservation), then open the HTML file and choose a viewer.
        Each run records the exact result, settlement count, error code, reported component,
        presentation state and the untouched original.
      </Text>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled: running }}
            disabled={running}
            onPress={() => actions[testID]()}
            style={({ pressed }) => [
              theme.button,
              running && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {fixture.map((line, index) => (
        <Text key={line} testID={`open-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      {rechecks.map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`open-check-presentation-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          presentation/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {records.map((record) => {
        const prefix = `open-check-${record.kind}-${record.entry}`;
        const tag = `${record.kind}/${record.entry}`;

        const rows: Array<[string, string]> = [
          ["result", record.result],
          ["settlements", String(record.settlements)],
          ["error", record.errorCode],
          ["activity", record.activity],
          ["presentation held", String(record.presentationHeld)],
          ["original intact", String(record.originalIntact)],
          ["content uri", record.contentUri],
        ];

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {/* `<kind>/<entry>` prefixes keep every rendered line globally unique. */}
            {rows.map(([field, value]) => (
              <Text
                key={field}
                testID={`${prefix}-${field.replaceAll(" ", "-")}`}
                selectable
                style={styles.log}
              >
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
  record: { gap: 6 },
  log: {
    color: colors.accent,
    backgroundColor: colors.background,
    fontSize: 12,
    lineHeight: 19,
    padding: 12,
    borderRadius: 8,
  },
});
