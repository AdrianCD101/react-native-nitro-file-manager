import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { lifecycleChecks } from "./checks/SharingLifecycleChecks";
import type { LifecycleRecord, PresentationRecheck } from "./checks/SharingLifecycleChecks";

type ButtonId =
  | "lifecycle-check-share-rotate-run"
  | "lifecycle-check-share-home-run"
  | "lifecycle-check-open-handoff-run"
  | "lifecycle-check-followup-run"
  | "lifecycle-check-presentation-run";

const buttons: Array<[ButtonId, string]> = [
  ["lifecycle-check-share-rotate-run", "Share, rotate, dismiss"],
  ["lifecycle-check-share-home-run", "Share, Home and back, dismiss"],
  ["lifecycle-check-open-handoff-run", "Open, rotate, hand off"],
  ["lifecycle-check-followup-run", "Follow-up share"],
  ["lifecycle-check-presentation-run", "Recheck presentation"],
];

/** Clauses of AS-22 this driver cannot reach, rendered so they are never silently dropped. */
const unreachable = [
  "Android Activity recreation: MainActivity declares orientation|screenSize (and more) in android:configChanges, so rotation is handled in place, not by recreating the host. A real recreation needs a change outside that list (font scale, density, locale) or Don’t keep activities, which a flow cannot trigger without a local script.",
  "Controlled JS runtime teardown before selection and during sending (SH14 / AS-10): needs a native runtime-teardown seam.",
  "Stale native callback isolation: needs an injected late chooser callback; here only JS-visible settlements and late progress events are counted.",
  "Instrumented resource lifetime (share-cache pins, open source backend, iOS controller and scope): needs native instrumentation.",
  "iOS leg (runtime teardown before selection and during sending): not built in this driver.",
];

function rows(record: LifecycleRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["activity", record.activity],
    ["late progress events", String(record.lateProgressEvents)],
    ["host left active", String(record.hostLeftActive)],
    ["landscape seen", String(record.landscapeSeen)],
    ["active at settlement", String(record.activeAtSettlement)],
    ["presentation held after", String(record.presentationHeldAfter)],
    ["source intact", String(record.sourceIntact)],
  ];
}

/**
 * AS-22 host lifecycle driver (Android reachable subset). The owned `cache/lifecycle/` fixture is
 * prepared on mount and removed on unmount. Each button fires one request without awaiting it,
 * so the chooser stays up while the flow rotates the device or presses Home; the request's rows
 * update in place once it settles.
 */
export function SharingLifecycleChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<LifecycleRecord>>(lifecycleChecks.getRecords());

  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>(
    lifecycleChecks.getRechecks(),
  );

  const [fixture, setFixture] = useState<Array<string>>(["lifecycle fixture: preparing"]);
  const [running, setRunning] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = lifecycleChecks.subscribe(() => {
      if (mounted.current) {
        setRecords(lifecycleChecks.getRecords());
      }
    });

    setRunning(true);
    void lifecycleChecks
      .prepare()
      .then(
        (lines) => {
          if (mounted.current) {
            setFixture(lines);
          }
        },
        (cause: unknown) => {
          if (mounted.current) {
            setFixture([`lifecycle error: ${String(cause)}`]);
          }
        },
      )
      .finally(() => {
        if (mounted.current) {
          setRunning(false);
        }
      });

    return () => {
      mounted.current = false;
      unsubscribe();
      void lifecycleChecks.cleanup();
    };
  }, []);

  const actions: Record<ButtonId, () => void> = {
    "lifecycle-check-share-rotate-run": () => lifecycleChecks.runShareRotate(),
    "lifecycle-check-share-home-run": () => lifecycleChecks.runShareHome(),
    "lifecycle-check-open-handoff-run": () => lifecycleChecks.runOpenRotateHandoff(),
    "lifecycle-check-followup-run": () => lifecycleChecks.runFollowupShare(),
    "lifecycle-check-presentation-run": () => {
      void lifecycleChecks.recheckPresentation().then(() => {
        if (mounted.current) {
          setRechecks(lifecycleChecks.getRechecks());
        }
      });
    },
  };

  const totals = lifecycleChecks.totals();

  const meta = running
    ? "working…"
    : lifecycleChecks.hasPending()
      ? "presenting…"
      : "fixture owned";

  return (
    <Screen route="SharingLifecycleChecks" title="AS-22 · Host lifecycle" meta={meta}>
      <Text style={theme.note}>
        Each button shares or opens the owned lifecycle.html without waiting, so the chooser stays
        up. While it is presented, rotate to landscape and back, or press Home and return to the
        app. Then dismiss with Back (or pick a viewer for the handoff case). Every request must
        settle exactly once with its own outcome, the gate must be free and the source intact, and a
        follow-up share must present and settle normally.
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
        <Text key={line} testID={`lifecycle-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="lifecycle-check-totals" selectable style={styles.log}>
        lifecycle requests: {totals.requests} settlements: {totals.settlements}
      </Text>
      {rechecks.map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`lifecycle-check-presentation-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          presentation/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {records.map((record) => {
        const prefix = `lifecycle-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
            {rows(record).map(([field, value]) => (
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
      <Text accessibilityRole="header" style={theme.sectionTitle}>
        Not reachable without native hooks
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
