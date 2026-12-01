import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { importChecks } from "./checks/PickerImportChecks";
import type { ImportRecord, ImportVariant } from "./checks/PickerImportChecks";
import { LineCard, RecordCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

const importCheckLabels = [
  ["Import check: default mode", "default"],
  ["Import check: copy mode", "copy"],
] as const satisfies ReadonlyArray<readonly [string, ImportVariant]>;

function importRows(record: ImportRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["error", record.errorCode],
    ["uri file scheme", String(record.uriIsFile)],
    ["uri owned", String(record.uriOwned)],
    ["basename", record.basename],
    ["size", record.size],
    ["type", record.type],
    ["sha256 match", String(record.hashMatch)],
    ["text match", String(record.textMatch)],
    ["imports delta", record.importsDelta],
    ["staging empty", String(record.stagingEmpty)],
    ["original intact", String(record.originalIntact)],
    ["copy removed", String(record.copyRemoved)],
  ];
}

/** AP-2 / P1: single-file import with omitted and explicit copy mode. */
export function ImportScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking } = runner;
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [records, setRecords] = useState<Array<ImportRecord>>([]);

  useFixtureLifecycle({
    prepare: () => importChecks.prepare(),
    cleanup: () => importChecks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runImportCheck = async (variant: ImportVariant): Promise<Array<string>> => {
    const record = await importChecks.run(variant, pick);

    if (mounted.current) {
      setRecords(importChecks.getRecords());
    }

    return [
      `entry ${record.entry}: result=${record.result}`,
      `settlements=${record.settlements} error=${record.errorCode}`,
      `${record.basename} · ${record.type} · ${record.size} bytes`,
      `sha256 match=${record.hashMatch} owned=${record.uriOwned} removed=${record.copyRemoved}`,
      "Select ap2/report.txt in the system chooser to exercise AP-2/P1.",
    ];
  };

  return (
    <Screen
      route="PickerImport"
      title="AP-2 / P1 import checks"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : "fixture owned"}
    >
      <Text style={theme.note}>
        The owned ap2/report.txt fixture is prepared when this screen opens and removed when it
        closes. Select it in the system chooser once with the mode omitted and once with mode copy.
        Each run records the returned copy&apos;s location, name, size, MIME, SHA-256 and text
        against independently specified values, the settlement count, import/staging counts, the
        untouched original, and removal of the copy.
      </Text>
      <View style={theme.buttonGrid}>
        {importCheckLabels.map(([title, variant]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`import-check-${variant}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runImportCheck(variant))}
          />
        ))}
      </View>
      <LineCard
        testID="import-check-fixture"
        lines={fixture}
        lineTestID={(index) => `import-check-fixture-${index}`}
      />
      {records.length > 0 && (
        <View style={[theme.directoryList, { marginTop: 16 }]}>
          {records.map((record) => (
            <RecordCard
              key={`${record.variant}/${record.entry}`}
              prefix={`import-check-${record.variant}-${record.entry}`}
              tag={`${record.variant}/${record.entry}`}
              title={`${record.variant} · entry ${record.entry}`}
              rows={importRows(record)}
            />
          ))}
        </View>
      )}
      <RunLog log={runner.log} />
    </Screen>
  );
}
