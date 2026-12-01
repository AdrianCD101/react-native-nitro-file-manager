import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { recoveryChecks, summaryOf } from "./checks/SharingRecoveryChecks";
import type { RecoveryRecord, StagingRow } from "./checks/SharingRecoveryChecks";

type ButtonId =
  | "recovery-check-preparation-run"
  | "recovery-check-armed-run"
  | "recovery-check-handoff-run"
  | "recovery-check-inspect-run"
  | "recovery-check-sweep-run"
  | "recovery-check-retry-run"
  | "recovery-check-retry-release";

const buttons: Array<[ButtonId, string]> = [
  ["recovery-check-preparation-run", "Hold preparation"],
  ["recovery-check-armed-run", "Hold armed handoff"],
  ["recovery-check-handoff-run", "Share and hand off"],
  ["recovery-check-inspect-run", "Inspect after relaunch"],
  ["recovery-check-sweep-run", "Sweep with clock"],
  ["recovery-check-retry-run", "Abort held, retry (AS-6)"],
  ["recovery-check-retry-release", "Release old hold"],
];

/** Clauses this driver cannot reach in-app, rendered so they are never silently dropped. */
const unreachable = [
  "Android provider reads after restart without an initialized React Native: proved from the host, not in-app. After the handoff scenario, kill the process (adb shell am kill, or restart-app without relaunching), confirm adb shell pidof com.nitrofilemanagerexample is empty, then read the provider-uri row with adb shell content read --uri <uri> on a root-capable image (adb root). The provider is not exported, so an unrooted shell gets a permission denial.",
  "Kill while the sheet is presented but before any handoff or dismissal: not built. The armed hold covers the window between arming and the persisted presentation record.",
  "Kill between the presentation commit and the persisted expiry write: a sub-millisecond window with no hold point; the armed hold is the closest reachable boundary.",
  "AS-6 retry isolation while the retry sheet is still up: the old hold is released after the retry settles, because the app cannot be tapped under the sheet.",
];

function rows(record: RecoveryRecord): Array<[string, string]> {
  const base: Array<[string, string]> = [
    ["phase", record.phase],
    ["batch", record.batchId],
  ];

  if (record.providerUri !== undefined) {
    base.push(["provider uri", record.providerUri]);
  }

  return [...base, ...record.checks.map((check): [string, string] => [check.field, check.actual])];
}

/**
 * AS-9 crash recovery driver (plus the AS-6 retry leg). The owned `cache/recovery/` fixture and
 * ledger are prepared on mount and removed on unmount; a process kill leaves both in place, so
 * records captured before a kill are inspected after the relaunch.
 */
export function SharingRecoveryChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<RecoveryRecord>>(recoveryChecks.getRecords());
  const [staging, setStaging] = useState<Array<StagingRow>>(recoveryChecks.getStaging());
  const [fixture, setFixture] = useState<Array<string>>(["recovery fixture: preparing"]);
  const [hold, setHold] = useState(recoveryChecks.holdLine());
  const [latest, setLatest] = useState(recoveryChecks.latestLine());
  const [running, setRunning] = useState(true);
  const mounted = useRef(true);

  const refresh = () => {
    if (!mounted.current) {
      return;
    }

    setRecords(recoveryChecks.getRecords());
    setStaging(recoveryChecks.getStaging());
    setHold(recoveryChecks.holdLine());
    setLatest(recoveryChecks.latestLine());
  };

  const onRefresh = useEffectEvent(() => {
    refresh();
  });

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = recoveryChecks.subscribe(() => onRefresh());

    void (async () => {
      try {
        const lines = await recoveryChecks.prepare();

        if (mounted.current) {
          setFixture(lines);
        }
      } catch (error) {
        if (mounted.current) {
          setFixture([`recovery error: ${String(error)}`]);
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
      void recoveryChecks.cleanup();
    };
  }, []);

  const run = (action: () => Promise<void>) => {
    setRunning(true);
    void (async () => {
      try {
        await action();
      } catch (error) {
        if (mounted.current) {
          setFixture((lines) => [...lines, `recovery error: ${String(error)}`]);
        }
      }

      if (mounted.current) {
        setRunning(false);
      }

      refresh();
    })();
  };

  const actions: Record<ButtonId, () => void> = {
    "recovery-check-preparation-run": () => run(() => recoveryChecks.runPreparation()),
    "recovery-check-armed-run": () => run(() => recoveryChecks.runArmed()),
    "recovery-check-handoff-run": () => run(() => recoveryChecks.runHandoff()),
    "recovery-check-inspect-run": () => run(() => recoveryChecks.inspectAfterRelaunch()),
    "recovery-check-sweep-run": () => run(() => recoveryChecks.runSweep()),
    // The retry stays pending while its sheet is up, so this action must not lock the buttons.
    "recovery-check-retry-run": () => {
      void recoveryChecks.runRetry().finally(refresh);
    },
    "recovery-check-retry-release": () => run(() => recoveryChecks.releaseRetry()),
  };

  const disabledReason = (id: ButtonId): boolean => {
    if (running) {
      return true;
    }

    const awaiting = recoveryChecks.awaitingInspection();
    const retrying = recoveryChecks.retryWaitingForRelease();

    switch (id) {
      case "recovery-check-retry-release":
        return !retrying;
      // The clocked sweep would remove the batches a kill scenario is waiting to inspect.
      case "recovery-check-sweep-run":
        return awaiting || retrying;
      default:
        return retrying;
    }
  };

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label]) => {
          const disabled = disabledReason(testID);

          return (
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
          );
        })}
      </View>
      <Text testID="recovery-check-hold" selectable style={styles.log}>
        {hold}
      </Text>
      <Text testID="recovery-check-summary-all" selectable style={styles.log}>
        recovery summary: {recoveryChecks.summaryAll(running)}
      </Text>
      {/* Header copy of the newest record, so flows never scroll the results list (September 24, 2026). */}
      <Text testID="recovery-check-latest" selectable style={styles.log}>
        {latest}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingRecoveryChecks"
      title="AS-9 · Crash recovery"
      meta={running ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Hold preparation or Hold armed handoff parks a share until the hold row reads hold: held;
        then kill and relaunch the app (restart-app), come back here and tap Inspect after relaunch.
        Share and hand off needs a recipient chosen in the sheet before the kill. Inspect runs one
        gated recovery share, whose own retention sweep reconciles the kept batches, then aborts it.
        Sweep with clock seeds batches and sweeps 25 hours ahead; it is disabled while a kill record
        waits for inspection.
        {Platform.OS === "android"
          ? " The handoff record shows the provider URI for the host-side read."
          : ""}
      </Text>
      {fixture.map((line, index) => (
        <Text key={line} testID={`recovery-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      {records.map((record) => {
        const prefix = `recovery-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
              {tag} summary: {summaryOf(record)}
            </Text>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
            {rows(record).map(([field, value]) => (
              <Text key={field} testID={`${prefix}-${kebab(field)}`} selectable style={styles.log}>
                {tag} {field}: {value}
              </Text>
            ))}
          </View>
        );
      })}
      {staging.map((row, index) => (
        <View key={`${row.label}-${index}`} style={styles.record}>
          <Text testID={`recovery-check-staging-${index + 1}`} selectable style={styles.log}>
            staging/{index + 1} {row.label}: {row.batches.length} batches
          </Text>
          {row.batches.map((line) => (
            <Text key={line} selectable style={styles.detail}>
              {line}
            </Text>
          ))}
        </View>
      ))}
      <Text accessibilityRole="header" style={theme.sectionTitle}>
        Not reachable in this driver
      </Text>
      {unreachable.map((line) => (
        <Text key={line} style={theme.note}>
          {line}
        </Text>
      ))}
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
