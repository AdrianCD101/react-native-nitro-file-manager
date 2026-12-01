import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { exclusionChecks } from "./checks/SharingExclusionChecks";
import type { ExclusionRecord, PresentationRecheck } from "./checks/SharingExclusionChecks";

const buttons = [
  ["exclusion-check-share-share-run", "Share vs share · AS-4"],
  ["exclusion-check-share-picker-run", "Share then picker · AS-13 (1)"],
  ["exclusion-check-picker-share-run", "Picker then share · AS-13 (2)"],
  ["exclusion-check-open-share-run", "Open then share · AS-21"],
  ["exclusion-check-open-open-run", "Open then open · AS-21"],
  ["exclusion-check-open-picker-run", "Open then picker · AS-21"],
  ["exclusion-check-picker-open-run", "Picker then open · AS-21"],
  ["exclusion-check-presentation-run", "Recheck presentation"],
  ["exclusion-check-cleanup", "Clean up"],
] as const;

/**
 * AS-4 / AS-13 / AS-21 driver. The owned exclusion fixture is prepared when the screen mounts. Each
 * button starts a first native UI (share sheet or DocumentsUI) and, while it is still presented,
 * fires a competing request against the shared presentation gate — the competitor must reject
 * `invalidArgument`. The button's own await returns once the competitor has settled; the first
 * UI's own row updates later, out of band, once it is dismissed (Back) or handed off.
 */
export function SharingExclusionChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<ExclusionRecord>>(exclusionChecks.getRecords());
  const [fixture, setFixture] = useState<Array<string>>(["exclusion fixture: preparing"]);

  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>(
    exclusionChecks.getRechecks(),
  );

  const [running, setRunning] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  // Late settlement of the first UI (after the flow/user dismisses it with Back) arrives here,
  // independent of any button press in flight.
  useEffect(() => {
    return exclusionChecks.subscribe(() => {
      if (mounted.current) {
        setRecords(exclusionChecks.getRecords());
      }
    });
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
        setFixture((lines) => [`exclusion error: ${String(error)}`, ...lines]);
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

  const prepare = useEffectEvent(() => {
    void runFixture(() => exclusionChecks.prepare());
  });

  useEffect(() => {
    prepare();
  }, []);

  const actions = {
    "exclusion-check-share-share-run": () => run(() => exclusionChecks.runShareShare()),
    "exclusion-check-share-picker-run": () => run(() => exclusionChecks.runSharePicker()),
    "exclusion-check-picker-share-run": () => run(() => exclusionChecks.runPickerShare()),
    "exclusion-check-open-share-run": () => run(() => exclusionChecks.runOpenShare()),
    "exclusion-check-open-open-run": () => run(() => exclusionChecks.runOpenOpen()),
    "exclusion-check-open-picker-run": () => run(() => exclusionChecks.runOpenPicker()),
    "exclusion-check-picker-open-run": () => run(() => exclusionChecks.runPickerOpen()),
    "exclusion-check-presentation-run": () =>
      run(async () => {
        await exclusionChecks.recheckPresentation();

        if (mounted.current) {
          setRechecks(exclusionChecks.getRechecks());
        }
      }),
    "exclusion-check-cleanup": () => runFixture(() => exclusionChecks.cleanup()),
  };

  const meta = running
    ? "working…"
    : exclusionChecks.hasPending()
      ? "presenting…"
      : "fixture owned";

  return (
    <Screen
      route="SharingExclusionChecks"
      title="AS-4 / AS-13 / AS-21 · Competing UI exclusion"
      meta={meta}
    >
      <Text style={theme.note}>
        Each button opens a first native UI (share sheet or DocumentsUI) against the owned exclusion
        fixture, then fires a competing request while it is still presented. The competitor must
        reject `invalidArgument` without replacing the first UI. Dismiss the first UI with Back; its
        row updates in place once it settles, and the presentation gate is rechecked free afterward.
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
        <Text key={line} testID={`exclusion-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      {rechecks.map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`exclusion-check-presentation-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          presentation/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {records.map((record) => {
        const prefix = `exclusion-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        const rows: Array<[string, string]> = [
          ["competitor result", record.competitorResult],
          ["competitor settlements", String(record.competitorSettlements)],
          ["presentation held after competitor", String(record.presentationHeldAfterCompetitor)],
          ["first result", record.firstResult],
          ["first settlements", String(record.firstSettlements)],
          ["presentation held after first", String(record.presentationHeldAfterFirst)],
        ];

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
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
