import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { PickerCaptureDateChecks } from "./checks/PickerCaptureDateChecks";
import type { CaptureDateRecord, CaptureDateVariant } from "./checks/PickerCaptureDateChecks";
import { LineCard, RecordCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

const captureDateLabels = [
  ["Pick the test photo", "single"],
  ["Pick it and request its location", "requested"],
  ["Pick up to 5 photos", "several"],
] as const satisfies ReadonlyArray<readonly [string, CaptureDateVariant]>;

function captureDateRows(record: CaptureDateRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["dates", record.dates],
    ["date verdict", record.dateVerdict],
    ["locations", record.locations],
    ["location verdict", record.locationVerdict],
  ];
}

export function CaptureDateScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking, cancelPick, report } = runner;
  const [checks] = useState(() => new PickerCaptureDateChecks());
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [records, setRecords] = useState<Array<CaptureDateRecord>>([]);
  const [summary, setSummary] = useState(() => checks.getSummary());

  useFixtureLifecycle({
    prepare: () => checks.prepare(),
    cleanup: () => checks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runCheck = async (variant: CaptureDateVariant): Promise<Array<string>> => {
    const record = await checks.run(variant, pick);

    if (mounted.current) {
      setRecords(checks.getRecords());
      setSummary(checks.getSummary());
    }

    return [
      `entry ${record.entry}: result=${record.result}`,
      record.dates,
      `date verdict: ${record.dateVerdict}`,
      record.locations,
      `location verdict: ${record.locationVerdict}`,
    ];
  };

  return (
    <Screen
      route="PickerCaptureDate"
      title="AP-25 capture dates and locations"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : undefined}
    >
      <Text style={theme.note}>
        Opening this screen saves an orange test photo dated 2030-06-15 09:30 +09:30 and taken at
        1.557, 110.344, so the photo picker lists it first. Pick the test photo: its date verdict
        should read match, its location verdict kept on iOS or removed on Android, and the summary
        pass. On Android 13 or later with SDK Extensions 23, then request its location: the picker
        asks once whether to include location info, remembers the answer and shows it on a button
        that changes it, and the verdict should follow. On other Android devices it should read
        removed. Pick up to 5 of your own photos to see the date and location of each. Leaving this
        screen removes the copies and the test photo. On iOS, grant full Photos access before
        opening AP-25 and confirm deletion when asked. The iOS picker offers its Location option
        only without that access: to check it, reset the access, reopen AP-25, and pick up to 5 of
        your own photos with Location off; each should read no location.
      </Text>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Cancel current pick / import"
          disabled={!isPicking}
          onPress={() => {
            if (cancelPick()) {
              report("Cancel current pick / import", ["abort requested"]);
            }
          }}
        />
        {captureDateLabels.map(([title, variant]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`capture-date-${variant}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runCheck(variant))}
          />
        ))}
      </View>
      <LineCard
        testID="capture-date-summary"
        lines={[`summary: ${summary}`]}
        lineTestID={() => "capture-date-summary-verdict"}
      />
      <LineCard
        testID="capture-date-fixture"
        lines={fixture}
        lineTestID={(index) => `capture-date-fixture-${index}`}
      />
      {records.length > 0 && (
        <View style={[theme.directoryList, { marginTop: 16 }]}>
          {records.map((record) => (
            <RecordCard
              key={`${record.variant}/${record.entry}`}
              prefix={`capture-date-${record.variant}-${record.entry}`}
              tag={`${record.variant}/${record.entry}`}
              title={`${record.variant} · entry ${record.entry}`}
              rows={captureDateRows(record)}
            />
          ))}
        </View>
      )}
      <RunLog log={runner.log} />
    </Screen>
  );
}
