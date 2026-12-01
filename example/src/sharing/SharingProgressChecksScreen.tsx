import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { progressChecks } from "./checks/SharingProgressChecks";
import type {
  PresentationRecheck,
  ProgressRecord,
  ProgressScenario,
  VerifyRecord,
} from "./checks/SharingProgressChecks";

type ButtonId =
  | "share-progress-check-known-run"
  | "share-progress-check-zero-run"
  | "share-progress-check-mixed-run"
  | "share-progress-check-unknown-run"
  | "share-progress-check-unknown-pipe-run"
  | "share-progress-check-saved-run"
  | "share-progress-check-saved-large-run"
  | "verify-saved-copy"
  | "share-progress-check-presentation-run";

const allButtons: Array<[ButtonId, string]> = [
  ["share-progress-check-known-run", "Share three large files · AS-7"],
  ["share-progress-check-zero-run", "Share zero-byte file · AS-7"],
  ["share-progress-check-mixed-run", "Share large + zero-byte · AS-7"],
  ["share-progress-check-unknown-run", "Share asset, unknown total · AS-7"],
  ["share-progress-check-unknown-pipe-run", "Share pipe, unknown total · SH3"],
  ["share-progress-check-saved-run", "Share, then delete originals · AS-1"],
  ["share-progress-check-saved-large-run", "Share large, then delete original · AS-1"],
  ["verify-saved-copy", "Verify saved copy · AS-1"],
  ["share-progress-check-presentation-run", "Recheck presentation"],
];

// iOS has no public share source without a size estimate, so the unknown-total button is
// Android only.
const buttons = allButtons.filter(
  ([id]) =>
    Platform.OS === "android" ||
    (id !== "share-progress-check-unknown-run" && id !== "share-progress-check-unknown-pipe-run"),
);

const ms = (value: number | undefined) => (value === undefined ? "none" : `${String(value)} ms`);

function progressRows(record: ProgressRecord): Array<[string, string]> {
  const { summary } = record;

  const rows: Array<[string, string]> = [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["error", record.errorCode],
    ["activity", record.activity],
    ["events observed", String(summary.events > 0)],
    ["throttled", String(summary.throttled)],
    ["bytes monotonic", String(summary.bytesMonotonic)],
    ["files monotonic", String(summary.filesMonotonic)],
    ["total files constant", String(summary.totalFilesConstant)],
    ["total files", summary.totalFiles],
    ["total bytes", summary.totalBytes],
    ["total bytes expected", String(summary.totalBytesExpected)],
    ["complete reported", String(summary.completeReported)],
    ["unchanged after complete", String(summary.unchangedAfterComplete)],
    ["final before settle", String(record.finalBeforeSettle)],
    ["final before host covered", record.finalBeforeHostCovered],
    ["presentation held", String(record.presentationHeld)],
  ];

  if (record.saved !== undefined) {
    rows.push(
      ["pre-delete hash expected", String(record.saved.preDeleteHashExpected)],
      ["originals removed", String(record.saved.originalsRemoved)],
      ["removed before settle", String(record.saved.removedBeforeSettle)],
      ["removal trigger", record.saved.trigger],
    );
  }

  // Timing observations: vary per run, recorded for the report, never asserted by a flow.
  rows.push(
    ["events", String(summary.events)],
    ["files sequence", summary.filesSequence],
    [
      "timeline",
      `complete ${ms(summary.completeAt)}, last event ${ms(summary.lastEventMs)}, host covered ${ms(
        record.hostCoveredAt,
      )}, settled ${ms(record.settledAt)}`,
    ],
  );

  return rows;
}

function verifyRows(record: VerifyRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["basename", record.basename],
    ["size", record.size],
    ["kind", record.kind],
    ["hash matches pre-delete", String(record.hashMatchesPreDelete)],
    ["hash matches expected", String(record.hashMatchesExpected)],
    ["originals absent", String(record.originalsAbsent)],
    ["saved copy removed", record.savedCopyRemoved],
  ];
}

/**
 * AS-7 progress and AS-1 saved-copy driver. The owned `cache/share-progress/` fixtures are
 * prepared when the screen mounts and removed when it unmounts. Each share button awaits the
 * whole request: the share sheet appears, the flow or person dismisses it or picks a
 * recipient, and the rows render once the request has settled.
 */
export function SharingProgressChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<ProgressRecord>>(progressChecks.getRecords());
  const [verifies, setVerifies] = useState<Array<VerifyRecord>>(progressChecks.getVerifies());

  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>(
    progressChecks.getRechecks(),
  );

  const [fixture, setFixture] = useState<Array<string>>(["share-progress fixtures: preparing"]);
  const [running, setRunning] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (action: () => Promise<void>, viaSystemUi = false) => {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);

    if (viaSystemUi) {
      setPresenting(true);
    }

    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setFixture((lines) => [`share-progress error: ${String(error)}`, ...lines]);
      }
    } finally {
      inFlight.current = false;

      if (mounted.current) {
        setRunning(false);
        setPresenting(false);
      }
    }
  };

  const prepare = useEffectEvent(() => {
    void run(async () => {
      const lines = await progressChecks.prepare();

      if (mounted.current) {
        setFixture(lines);
      }
    });
  });

  useEffect(() => {
    prepare();

    return () => {
      void progressChecks.cleanup();
    };
  }, []);

  const share = (scenario: ProgressScenario) =>
    run(async () => {
      await progressChecks.run(scenario);

      if (mounted.current) {
        setRecords(progressChecks.getRecords());
      }
    }, true);

  const actions: Record<ButtonId, () => Promise<void>> = {
    "share-progress-check-known-run": () => share("known"),
    "share-progress-check-zero-run": () => share("zero"),
    "share-progress-check-mixed-run": () => share("mixed"),
    "share-progress-check-unknown-run": () => share("unknown"),
    "share-progress-check-unknown-pipe-run": () => share("unknown-pipe"),
    "share-progress-check-saved-run": () => share("saved"),
    "share-progress-check-saved-large-run": () => share("saved-large"),
    "verify-saved-copy": () =>
      run(async () => {
        await progressChecks.verifySavedCopy();

        if (mounted.current) {
          setVerifies(progressChecks.getVerifies());
        }
      }, true),
    "share-progress-check-presentation-run": () =>
      run(async () => {
        await progressChecks.recheckPresentation();

        if (mounted.current) {
          setRechecks(progressChecks.getRechecks());
        }
      }),
  };

  const meta = presenting ? "sharing…" : running ? "working…" : "fixture owned";

  return (
    <Screen route="SharingProgressChecks" title="AS-7 / AS-1 · Share progress" meta={meta}>
      <Text style={theme.note}>
        Each share records every onProgress event: bytes and files never decrease, totals stay
        constant, the event count fits the 100 ms throttle, and the complete report arrives before
        settlement. Dismiss the sheet to settle. For AS-1, share then save to Files; the originals
        are deleted once the sheet is up, then Verify saved copy picks the saved file back and
        compares its sha256. The Android emulator has no storing recipient for AS-1.
      </Text>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled: running }}
            disabled={running}
            onPress={() => {
              void actions[testID]();
            }}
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
        <Text
          key={line}
          testID={`share-progress-check-fixture-${index}`}
          selectable
          style={styles.log}
        >
          {line}
        </Text>
      ))}
      {rechecks.map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`share-progress-check-presentation-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          presentation/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {verifies.map((record) => {
        const prefix = `share-progress-check-verify-${record.entry}`;
        const tag = `verify/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {verifyRows(record).map(([field, value]) => (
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
      {records.map((record) => {
        const prefix = `share-progress-check-${record.scenario}-${record.entry}`;
        const tag = `${record.scenario}/${record.entry}`;

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {/* `<scenario>/<entry>` prefixes keep every rendered line globally unique. */}
            {progressRows(record).map(([field, value]) => (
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
