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
  ["Pick up to 5 photos", "several"],
] as const satisfies ReadonlyArray<readonly [string, CaptureDateVariant]>;

function captureDateRows(record: CaptureDateRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["dates", record.dates],
    ["verdict", record.verdict],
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
      `verdict: ${record.verdict}`,
    ];
  };

  return (
    <Screen
      route="PickerCaptureDate"
      title="AP-25 capture dates"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : undefined}
    >
      <Text style={theme.note}>
        Opening this screen saves an orange test photo dated 2030-06-15 09:30 +09:30, so the photo
        picker lists it first. Pick the test photo: its verdict should read match, and the summary
        pass. Pick your own photos to see the date of each; a photo without an EXIF date shows no
        capture date. Leaving this screen removes the copies and the test photo. On iOS, grant full
        Photos access before opening AP-25 and confirm deletion when asked.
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
