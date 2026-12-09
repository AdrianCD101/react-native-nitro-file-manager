import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { kebab } from "../driverSupport";
import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { checksOf, hiddenActivityChecks, summaryOf } from "./checks/SharingHiddenActivityChecks";
import type {
  HiddenActivityKind,
  HiddenActivityRecord,
} from "./checks/SharingHiddenActivityChecks";

type ButtonId = "hidden-check-baseline-run" | "hidden-check-excluded-run";

const buttons: Array<[ButtonId, string, HiddenActivityKind]> = [
  ["hidden-check-baseline-run", "Share, nothing excluded · AS-23", "baseline"],
  ["hidden-check-excluded-run", "Share, Copy excluded · AS-23", "excluded"],
];

type DriverState = {
  records: Array<HiddenActivityRecord>;
  fixture: string;
  preparing: boolean;
};

/**
 * AS-23 hidden-activity driver. The owned `cache/hidden-activities/` fixture is prepared on mount
 * and removed on unmount. Each button fires one share without awaiting it; the flow reads the
 * sheet's actions, then closes it.
 */
export function SharingHiddenActivityChecksScreen(): React.JSX.Element {
  const { records, fixture, preparing } = useHiddenActivityDriver();
  const pending = hiddenActivityChecks.hasPending();
  const busy = preparing || pending;

  const header = (
    <>
      <View style={theme.buttonGrid}>
        {buttons.map(([testID, label, kind]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => hiddenActivityChecks.start(kind)}
            style={({ pressed }) => [
              styles.button,
              busy && theme.buttonDisabled,
              pressed && theme.buttonPressed,
            ]}
          >
            <Text style={theme.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text testID="hidden-check-fixture" selectable style={styles.log}>
        {fixture}
      </Text>
      <Text testID="hidden-check-summary-all" selectable style={styles.log}>
        hidden summary: {hiddenActivityChecks.summaryAll()}
      </Text>
      <Text testID="hidden-check-latest" selectable style={styles.log}>
        {hiddenActivityChecks.latestLine()}
      </Text>
    </>
  );

  return (
    <Screen
      route="SharingHiddenActivityChecks"
      title="AS-23 · Hidden share activities"
      meta={metaOf(preparing, pending)}
      header={header}
    >
      <Text style={theme.note}>
        iOS: share with nothing excluded and see Copy in the sheet, then share with Copy excluded
        and see it gone. Close each sheet without choosing an action; each request must settle as
        dismissed with the gate released. Android ignores the exclusion.
      </Text>
      {records.map((record) => (
        <RecordRows key={record.entry} record={record} />
      ))}
    </Screen>
  );
}

/** The driver's records and fixture line, with the fixture owned for the screen's lifetime. */
function useHiddenActivityDriver(): DriverState {
  const [records, setRecords] = useState(hiddenActivityChecks.getRecords());
  const [fixture, setFixture] = useState("hidden fixture: preparing");
  const [preparing, setPreparing] = useState(true);

  useEffect(() => {
    let mounted = true;

    const unsubscribe = hiddenActivityChecks.subscribe(() => {
      if (mounted) {
        setRecords(hiddenActivityChecks.getRecords());
      }
    });

    void hiddenActivityChecks
      .prepare()
      .catch((cause: unknown) => `hidden fixture error: ${String(cause)}`)
      .then((line) => {
        if (mounted) {
          setFixture(line);
          setPreparing(false);
        }
      });

    return () => {
      mounted = false;
      unsubscribe();
      void hiddenActivityChecks.cleanup();
    };
  }, []);

  return { records, fixture, preparing };
}

function metaOf(preparing: boolean, pending: boolean): string {
  if (preparing) {
    return "working…";
  }

  return pending ? "presenting…" : "fixture owned";
}

/** One request's rows. A failed check shows its expected value once the request is final. */
function RecordRows({ record }: { record: HiddenActivityRecord }): React.JSX.Element {
  const prefix = `hidden-check-${String(record.entry)}`;
  const tag = `${String(record.entry)}/${record.kind}`;

  return (
    <View testID={prefix} style={styles.record}>
      <Text testID={`${prefix}-summary`} selectable style={styles.summary}>
        {tag} summary: {summaryOf(record)}
      </Text>
      {checksOf(record).map((check) => (
        <Text
          key={check.field}
          testID={`${prefix}-${kebab(check.field)}`}
          selectable
          style={styles.log}
        >
          {tag} {check.field}: {check.actual}
          {record.final && check.actual !== check.expected ? ` (expected ${check.expected})` : ""}
        </Text>
      ))}
      <Text testID={`${prefix}-activity-seen`} selectable style={styles.detail}>
        {tag} activity seen: {record.activity}
      </Text>
    </View>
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
