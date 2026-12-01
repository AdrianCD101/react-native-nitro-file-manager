import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { SHARE_ITEM_COUNT, sourceChecks } from "./checks/SharingSourceChecks";
import type {
  PickRecord,
  PickSlot,
  PresentationRecheck,
  ShareRecord,
} from "./checks/SharingSourceChecks";

type ButtonId =
  | "share-source-check-pick-report"
  | "share-source-check-pick-extensionless"
  | "share-source-check-share-run"
  | "share-source-check-presentation-run";

const IOS = Platform.OS === "ios";

const buttons: Array<[ButtonId, string]> = [
  ["share-source-check-pick-report", "Pick as5-report.txt (open mode)"],
  [
    "share-source-check-pick-extensionless",
    IOS ? "Pick as5-picked-notes (open mode)" : "Pick mime-png-as5-notes (open mode)",
  ],
  ["share-source-check-share-run", IOS ? "Share all four sources" : "Share all six sources"],
  ["share-source-check-presentation-run", "Recheck presentation"],
];

/** Clauses of AS-5 this driver cannot reach, rendered so they are never silently dropped. */
const unreachable = IOS
  ? [
      "Provider pipes and unknown-length streams: no pipe provider on iOS (contract ambiguity 8).",
      "Genuine external and cloud providers (iCloud Drive, third-party File Providers): deferred September 22, 2026. The originals are picked from this app’s own folder in Files (On My iPhone).",
      "Bundled asset: iOS has no asset:// source; the bundled-asset variant is covered on Android.",
      "Provider-declared MIME on an extensionless name: no controlled Files provider types a file on iOS; the extensionless original has no MIME, and its staged copy must keep none.",
      "Recipient-app readback: prepared copies are read back from the library staging directory, the file URLs the share sheet is handed.",
    ]
  : [
      "Genuine external and cloud providers: deferred September 22, 2026.",
      "Recipient-app readback: the emulator has no storing recipient; prepared copies are read back through the library share provider instead.",
      "iOS leg: see this screen on the iOS simulator (no asset:// source and no Harness provider there).",
    ];

const ms = (value: number | undefined) => (value === undefined ? "none" : `${String(value)} ms`);

function pickRows(record: PickRecord): Array<[string, string]> {
  const originalLocation: Array<[string, string]> =
    record.originalLocation === undefined
      ? []
      : [["original location", String(record.originalLocation)]];

  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["basename", record.basename],
    ["name matches", String(record.nameMatches)],
    ["scheme", record.scheme],
    ...originalLocation,
    ["type", record.type],
    ["type expected", String(record.typeExpected)],
    ["size", record.size],
    ["hash expected", String(record.hashExpected)],
  ];
}

function shareRows(record: ShareRecord): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["error", record.errorCode],
    ["activity", record.activity],
    ["returned promptly", String(record.returnedPromptly)],
    ["ui responsive", String(record.uiResponsive)],
    ["complete reported", String(record.completeReported)],
    ["complete before host covered", record.completeBeforeHostCovered],
    ["batch found", String(record.batchFound)],
    ["batch items", record.batchItems],
    ["presentation held", String(record.presentationHeld)],
  ];

  for (const item of record.items) {
    const key = `item ${String(item.index)}`;
    rows.push(
      [`${key} label`, item.label],
      [`${key} staged name`, item.stagedName],
      [`${key} name expected`, String(item.nameExpected)],
      [`${key} ${IOS ? "staged type" : "provider type"}`, item.providerType],
      [`${key} type expected`, String(item.typeExpected)],
    );

    if (item.typeMatchesOriginal !== undefined) {
      rows.push([`${key} type matches original`, String(item.typeMatchesOriginal)]);
    }

    rows.push(
      [`${key} staged size`, item.stagedSize],
      [`${key} staged hash expected`, String(item.stagedHashExpected)],
      [`${key} original hash unchanged`, String(item.originalHashUnchanged)],
      [`${key} source size`, item.sourceSize],
      [`${key} source size expected`, String(item.sourceSizeExpected)],
      [`${key} summary`, item.summary],
    );
  }

  // Timing observations: vary per run, recorded for the report, never asserted by a flow.
  rows.push([
    "timeline",
    `call returned ${ms(record.callReturnMs)}, max js gap ${ms(record.maxGapMs)} over ${String(
      record.ticks,
    )} ticks, complete ${ms(record.completeAt)}, host covered ${ms(
      record.hostCoveredAt,
    )}, settled ${ms(record.settledAt)}`,
  ]);

  return rows;
}

function RecordRows({
  prefix,
  tag,
  rows,
}: {
  prefix: string;
  tag: string;
  rows: Array<[string, string]>;
}): React.JSX.Element {
  return (
    <View testID={prefix} style={styles.record}>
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
}

/**
 * AS-5 source-variant driver (Android and iOS reachable subsets). The owned
 * `cache/share-sources/` fixtures and the picked folder (`cache/harness-saf/as5/` on Android,
 * `Documents/as5/` on iOS) are prepared when the screen mounts and removed when it unmounts.
 * Pick both originals (Harness › as5 in DocumentsUI, or as5 in the iOS Files picker), then share
 * every source; the share button awaits the whole request (dismiss the sheet to settle), then
 * reads each prepared copy back.
 */
export function SharingSourceChecksScreen(): React.JSX.Element {
  const [picks, setPicks] = useState<Array<PickRecord>>(sourceChecks.getPicks());
  const [shares, setShares] = useState<Array<ShareRecord>>(sourceChecks.getShares());
  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>(sourceChecks.getRechecks());
  const [fixture, setFixture] = useState<Array<string>>(["share-source fixtures: preparing"]);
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
        setFixture((lines) => [`share-source error: ${String(error)}`, ...lines]);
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
      const lines = await sourceChecks.prepare();

      if (mounted.current) {
        setFixture(lines);
      }
    });
  });

  useEffect(() => {
    prepare();

    return () => {
      void sourceChecks.cleanup();
    };
  }, []);

  const pick = (slot: PickSlot) =>
    run(async () => {
      await sourceChecks.pick(slot);

      if (mounted.current) {
        setPicks(sourceChecks.getPicks());
      }
    }, true);

  const actions: Record<ButtonId, () => Promise<void>> = {
    "share-source-check-pick-report": () => pick("report"),
    "share-source-check-pick-extensionless": () => pick("extensionless"),
    "share-source-check-share-run": () =>
      run(async () => {
        await sourceChecks.share();

        if (mounted.current) {
          setShares(sourceChecks.getShares());
        }
      }, true),
    "share-source-check-presentation-run": () =>
      run(async () => {
        await sourceChecks.recheckPresentation();

        if (mounted.current) {
          setRechecks(sourceChecks.getRechecks());
        }
      }),
  };

  const meta = presenting ? "picking / sharing…" : running ? "working…" : "fixture owned";

  return (
    <Screen
      route="SharingSourceChecks"
      title="AS-5 · Picked, extensionless and bundled sources"
      meta={meta}
    >
      {IOS ? (
        <Text style={theme.note}>
          Pick both originals from On My iPhone › NitroFileManagerExample › as5 in open mode (the
          Files picker opens there), then share them together with an owned extensionless file and
          an owned 16 MiB file ({SHARE_ITEM_COUNT} sources). Dismiss the sheet with an outside tap.
          Each prepared copy is read back from the library staging directory: staged name, staged
          MIME (from its UTType) against the original&apos;s, and sha256, plus the sha256 of every
          original after settlement. The share call must return promptly and JS must keep ticking
          while native preparation runs.
        </Text>
      ) : (
        <Text style={theme.note}>
          Pick both originals from Harness › as5 in open mode, then share them together with an
          owned extensionless file, an owned 16 MiB file, a bundled asset and a pipe-backed content
          source of unknown length. Dismiss the sheet with Back. Each prepared copy is read back
          through the library share provider: staged name, provider MIME and sha256, plus the sha256
          of every original after settlement. The share call must return promptly and JS must keep
          ticking while native preparation runs.
        </Text>
      )}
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
          testID={`share-source-check-fixture-${index}`}
          selectable
          style={styles.log}
        >
          {line}
        </Text>
      ))}
      {rechecks.map((recheck) => (
        <Text
          key={recheck.entry}
          testID={`share-source-check-presentation-${recheck.entry}-held`}
          selectable
          style={styles.log}
        >
          presentation/{recheck.entry} held: {String(recheck.held)}
        </Text>
      ))}
      {picks.map((record) => (
        <RecordRows
          key={`${record.slot}/${record.entry}`}
          prefix={`share-source-check-pick-${record.slot}-${record.entry}`}
          tag={`pick-${record.slot}/${record.entry}`}
          rows={pickRows(record)}
        />
      ))}
      {shares.map((record) => (
        <RecordRows
          key={`share/${record.entry}`}
          prefix={`share-source-check-share-${record.entry}`}
          tag={`share/${record.entry}`}
          rows={shareRows(record)}
        />
      ))}
      <Text accessibilityRole="header" style={theme.sectionTitle}>
        {IOS ? "Not reachable on the iOS simulator" : "Not reachable on the Android emulator"}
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
