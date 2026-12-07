import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { PickerMediaChecks } from "./checks/PickerMediaChecks";
import type { MediaRecord, MediaVariant } from "./checks/PickerMediaChecks";
import { LineCard, RecordCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

const mediaCheckLabels = [
  ["Pick one photo or video", "single"],
  ["Pick up to 3 photos and videos", "limit3"],
  ["Pick videos only", "videos"],
] as const satisfies ReadonlyArray<readonly [string, MediaVariant]>;

function mediaRows(record: MediaRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["import starts", record.importStarts],
    ["import ms", record.importMs],
    ["files", record.files],
    ["owned", String(record.owned)],
    ["staging empty", String(record.stagingEmpty)],
  ];
}

/** AP-24: media library picks through the system photo picker (ADR-0043). */
export function MediaImportScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking, cancelPick, report } = runner;
  const [mediaChecks] = useState(() => new PickerMediaChecks());
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [records, setRecords] = useState<Array<MediaRecord>>([]);

  useFixtureLifecycle({
    prepare: () => mediaChecks.prepare(),
    cleanup: () => mediaChecks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runMediaCheck = async (variant: MediaVariant): Promise<Array<string>> => {
    const record = await mediaChecks.run(variant, pick);

    if (mounted.current) {
      setRecords(mediaChecks.getRecords());
    }

    return [
      `entry ${record.entry}: result=${record.result}`,
      `import starts=${record.importStarts} import ms=${record.importMs}`,
      record.files,
    ];
  };

  return (
    <Screen
      route="PickerMediaImport"
      title="AP-24 photo picker import"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : undefined}
    >
      <Text style={theme.note}>
        Each button opens the system photo picker. For a single pick, choose the blue test photo.
        You can also pick your own media: HEIC should stay HEIC, a Live Photo should arrive as its
        still, and a video should arrive unconverted. While an iCloud item loads, try Cancel.
        Leaving this screen removes the copies and the test photo. On iOS, grant full Photos access
        before opening AP-24 and confirm deletion when asked.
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
        {mediaCheckLabels.map(([title, variant]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`media-check-${variant}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runMediaCheck(variant))}
          />
        ))}
      </View>
      <LineCard
        testID="media-check-fixture"
        lines={fixture}
        lineTestID={(index) => `media-check-fixture-${index}`}
      />
      {records.length > 0 && (
        <View style={[theme.directoryList, { marginTop: 16 }]}>
          {records.map((record) => (
            <RecordCard
              key={`${record.variant}/${record.entry}`}
              prefix={`media-check-${record.variant}-${record.entry}`}
              tag={`${record.variant}/${record.entry}`}
              title={`${record.variant} · entry ${record.entry}`}
              rows={mediaRows(record)}
            />
          ))}
        </View>
      )}
      <RunLog log={runner.log} />
    </Screen>
  );
}
