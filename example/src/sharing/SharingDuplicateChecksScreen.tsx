import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { duplicateChecks, summaryOf } from "./checks/SharingDuplicateChecks";
import type { DuplicateRecord } from "./checks/SharingDuplicateChecks";

type ButtonId = "duplicate-check-share-run" | "duplicate-check-verify-run";

const buttons: Array<[ButtonId, string]> = [
  ["duplicate-check-share-run", "Share duplicates · AS-2"],
  ["duplicate-check-verify-run", "Verify saved copies · AS-2"],
];

/**
 * AS-2 duplicate names driver. The owned `cache/duplicate/` sources are prepared on mount and
 * removed on unmount; saved Files copies are removed by Verify saved copies.
 */
export function SharingDuplicateChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<DuplicateRecord>>(duplicateChecks.getRecords());
  const [fixture, setFixture] = useState("duplicate fixture: preparing");
  const [running, setRunning] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    void (async () => {
      try {
        const line = await duplicateChecks.prepare();

        if (mounted.current) {
          setFixture(line);
        }
      } catch (error) {
        if (mounted.current) {
          setFixture(`duplicate fixture error: ${String(error)}`);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }
    })();

    return () => {
      mounted.current = false;
      void duplicateChecks.cleanup();
    };
  }, []);

  const run = (action: () => Promise<DuplicateRecord>) => {
    setRunning(true);
    void (async () => {
      try {
        await action();
      } catch (error) {
        if (mounted.current) {
          setFixture(`duplicate error: ${String(error)}`);
        }
      }

      if (!mounted.current) {
        return;
      }

      setRecords(duplicateChecks.getRecords());
      setRunning(false);
    })();
  };

  const actions: Record<ButtonId, () => void> = {
    "duplicate-check-share-run": () => run(() => duplicateChecks.share()),
    "duplicate-check-verify-run": () => run(() => duplicateChecks.verify()),
  };

  const header = (
    <>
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
              styles.button,
              running && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text testID="duplicate-check-fixture" selectable style={styles.log}>
        {fixture}
      </Text>
      <Text testID="duplicate-check-summary-all" selectable style={styles.log}>
        duplicate summary: {duplicateChecks.summaryAll(running)}
      </Text>
      {/* Header copy of the newest record, so a flow gates each action without reading a results row. */}
      <Text testID="duplicate-check-latest" selectable style={styles.log}>
        {duplicateChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingDuplicateChecks"
      title="AS-2 · Duplicate names"
      meta={running ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Share duplicates shares first, second, first (two report.txt files with different contents).
        Save them to Files (On My iPhone). Verify saved copies opens Files in multi-select: select
        the three report copies and tap Open. Order rows are observations; Files renames the
        clashes.
      </Text>
      {records.map((record) => {
        const prefix = `duplicate-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {summaryOf(record)}
            </Text>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
            {record.checks.map((check) => (
              <Text
                key={check.field}
                testID={`${prefix}-${kebab(check.field)}`}
                selectable
                style={styles.log}
              >
                {tag} {check.field}: {check.actual}
                {check.actual === check.expected ? "" : ` (expected ${check.expected})`}
              </Text>
            ))}
            {record.observations.map(([field, value]) => (
              <Text
                key={field}
                testID={`${prefix}-${kebab(field)}`}
                selectable
                style={styles.detail}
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
