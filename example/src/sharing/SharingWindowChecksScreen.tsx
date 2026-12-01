import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { summaryOf, windowChecks } from "./checks/SharingWindowChecks";
import type { WindowRecord } from "./checks/SharingWindowChecks";

type ButtonId =
  | "window-check-later-run"
  | "window-check-cleanup-run"
  | "window-check-sweep-run"
  | "window-check-stream-run"
  | "window-check-commit-run"
  | "window-check-visible-run"
  | "window-check-retry-run"
  | "window-check-kill-run"
  | "window-check-inspect-run"
  | "window-check-sheet-kill-run";

const allButtons: Array<[ButtonId, string]> = [
  ["window-check-later-run", "Fail later attachment"],
  ["window-check-cleanup-run", "Fail copy and cleanup"],
  ["window-check-sweep-run", "Fail sweep"],
  ["window-check-stream-run", "Fail streamed attachment"],
  ["window-check-commit-run", "Abort after commit"],
  ["window-check-visible-run", "Abort under sheet"],
  ["window-check-retry-run", "Abort held, retry under sheet"],
  ["window-check-kill-run", "Hold after commit for kill"],
  ["window-check-inspect-run", "Inspect after kill"],
  ["window-check-sheet-kill-run", "Leave sheet up for kill"],
];

// iOS has no streaming provider; its later-attachment case is the injected fault.
const buttons = allButtons.filter(
  ([id]) => Platform.OS === "android" || id !== "window-check-stream-run",
);

/**
 * SH7 / SH8 / SH10 / SH12 timing-window driver. The owned `cache/window-checks/` fixture and
 * ledger are prepared on mount and removed on unmount; a process kill leaves both in place, so
 * the SH12 record captured before a kill is inspected after the relaunch.
 */
export function SharingWindowChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<WindowRecord>>(windowChecks.getRecords());
  const [fixture, setFixture] = useState<Array<string>>(["window fixture: preparing"]);
  const [hold, setHold] = useState(windowChecks.holdLine());
  const [latest, setLatest] = useState(windowChecks.latestLine());
  const [running, setRunning] = useState(true);
  const mounted = useRef(true);

  const refresh = () => {
    if (!mounted.current) {
      return;
    }

    setRecords(windowChecks.getRecords());
    setHold(windowChecks.holdLine());
    setLatest(windowChecks.latestLine());
  };

  const onRefresh = useEffectEvent(() => {
    refresh();
  });

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = windowChecks.subscribe(() => onRefresh());

    void (async () => {
      try {
        const lines = await windowChecks.prepare();

        if (mounted.current) {
          setFixture(lines);
        }
      } catch (error) {
        if (mounted.current) {
          setFixture([`window error: ${String(error)}`]);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }

      onRefresh();
    })();

    return () => {
      mounted.current = false;
      unsubscribe();
      void windowChecks.cleanup();
    };
  }, []);

  const run = (action: () => Promise<void>) => {
    setRunning(true);
    void (async () => {
      try {
        await action();
      } catch (error) {
        if (mounted.current) {
          setFixture((lines) => [...lines, `window error: ${String(error)}`]);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }

      refresh();
    })();
  };

  const actions: Record<ButtonId, () => void> = {
    "window-check-later-run": () => run(() => windowChecks.runLaterAttachment()),
    "window-check-cleanup-run": () => run(() => windowChecks.runFailedCleanup()),
    "window-check-sweep-run": () => run(() => windowChecks.runSweepFailure()),
    "window-check-stream-run": () => run(() => windowChecks.runStreamFailure()),
    "window-check-commit-run": () => run(() => windowChecks.runAbortAfterCommit()),
    "window-check-visible-run": () => run(() => windowChecks.runAbortUnderSheet()),
    "window-check-retry-run": () => run(() => windowChecks.runRetryUnderSheet()),
    "window-check-kill-run": () => run(() => windowChecks.runKillAfterCommit()),
    "window-check-inspect-run": () => run(() => windowChecks.inspectAfterKill()),
    "window-check-sheet-kill-run": () => run(() => windowChecks.runKillUnderSheet()),
  };

  const disabled = (id: ButtonId): boolean => {
    if (running) {
      return true;
    }

    if (id === "window-check-inspect-run") {
      return !windowChecks.awaitingKill();
    }

    return windowChecks.hasOpenRecord();
  };

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label]) => {
          const off = disabled(testID);

          return (
            <Pressable
              key={testID}
              testID={testID}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
              disabled={off}
              onPress={() => actions[testID]()}
              style={({ pressed }) => [
                styles.button,
                off && theme.buttonDisabled,
                pressed && theme.buttonPressed,
              ]}
            >
              <Text style={theme.buttonText}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {fixture.map((line, index) => (
        <Text key={line} testID={`window-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="window-check-hold" selectable style={styles.log}>
        {hold}
      </Text>
      <Text testID="window-check-summary-all" selectable style={styles.log}>
        window summary: {windowChecks.summaryAll(running)}
      </Text>
      <Text testID="window-check-latest" selectable style={styles.log}>
        {latest}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingWindowChecks"
      title="SH7 · SH8 · SH10 · SH12"
      meta={running ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        The fault buttons reject before any sheet. Abort after commit, Abort under sheet and Abort
        held, retry under sheet leave a share sheet up: dismiss it, and the record settles. Hold
        after commit for kill parks the share after its sheet was accepted; kill and relaunch the
        app, come back here and tap Inspect after kill. Leave sheet up for kill uses no hold: wait
        for the sheet, kill and relaunch, then inspect its persisted presentation expiry.
      </Text>
      {records.map((record) => {
        const prefix = `window-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {summaryOf(record)}
            </Text>
            <Text testID={`${prefix}-phase`} selectable style={styles.log}>
              {tag} phase: {record.phase}
            </Text>
            <Text testID={`${prefix}-batch`} selectable style={styles.log}>
              {tag} batch: {record.batchId}
            </Text>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
            {record.checks.map((item) => (
              <Text
                key={item.field}
                testID={`${prefix}-${kebab(item.field)}`}
                selectable
                style={styles.detail}
              >
                {tag} {item.field}: {item.actual}
                {item.actual === item.expected ? "" : ` (expected ${item.expected})`}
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
  button: { ...theme.button, minHeight: 36, paddingVertical: 6, paddingHorizontal: 10 },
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
    lineHeight: 17,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  detail: { color: colors.muted, fontSize: 11, lineHeight: 17 },
});
