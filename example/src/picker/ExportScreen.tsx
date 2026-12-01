import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { exportChecks } from "./checks/PickerExportChecks";
import type { ExportRecord, ExportVariant } from "./checks/PickerExportChecks";
import { LineCard, RecordCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

const exportCheckLabels = [
  ["Export check: default name", "default"],
  ["Export check: renamed", "renamed"],
] as const satisfies ReadonlyArray<readonly [string, ExportVariant]>;

function exportRows(record: ExportRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["settlements", String(record.settlements)],
    ["error", record.errorCode],
    ["destination free", record.destinationFree],
    ["uri scheme", record.uriScheme],
    ["basename", record.basename],
    ["size", record.size],
    ["type", record.type],
    ["sha256 match", String(record.hashMatch)],
    ["text match", String(record.textMatch)],
    ["source intact", String(record.sourceIntact)],
    ["staging empty", String(record.stagingEmpty)],
    ["append readback", String(record.appendReadback)],
    ["destination removed", String(record.destinationRemoved)],
    ["uri", record.uri],
  ];
}

/** AP-21 / E1: export a copy to a real destination and read it back. */
export function ExportScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking } = runner;
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [records, setRecords] = useState<Array<ExportRecord>>([]);

  const [free, setFree] = useState<Record<ExportVariant, string>>({
    default: "pending",
    renamed: "pending",
  });

  useFixtureLifecycle({
    prepare: async () => {
      const lines = await exportChecks.prepare();

      if (mounted.current) {
        setFree(exportChecks.destinationFree());
      }

      return lines;
    },
    cleanup: () => exportChecks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runExportCheck = async (variant: ExportVariant): Promise<Array<string>> => {
    const record = await exportChecks.run(variant, pick);

    if (mounted.current) {
      setRecords(exportChecks.getRecords());
      setFree(exportChecks.destinationFree());
    }

    return [
      `entry ${record.entry}: result=${record.result}`,
      `settlements=${record.settlements} error=${record.errorCode}`,
      `${record.basename} · ${record.type} · ${record.size} bytes`,
      `sha256 match=${record.hashMatch} scheme=${record.uriScheme} removed=${record.destinationRemoved}`,
      "Save into a system location in the chooser to exercise AP-21/E1.",
    ];
  };

  return (
    <Screen
      route="PickerExport"
      title="AP-21 / E1 export checks"
      meta={isPicking ? "exporting…" : isRunning ? "working…" : "fixture owned"}
    >
      <Text style={theme.note}>
        The owned ap21/report.txt fixture is prepared when this screen opens and removed when it
        closes. Export it once with the destination name left to the source&apos;s basename and once
        with a suggested name. The user picks the real destination in the system chooser; nothing
        here scripts that choice. Each run records the returned destination&apos;s scheme, name,
        size, MIME, SHA-256 and text against independently specified values, the settlement count,
        staging emptiness, the untouched source, an append-then-read-back round trip, and removal of
        the destination.
      </Text>
      <View style={theme.buttonGrid}>
        {exportCheckLabels.map(([title, variant]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`export-check-${variant}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runExportCheck(variant))}
          />
        ))}
      </View>
      {exportCheckLabels.map(([, variant]) => (
        <Text
          key={variant}
          testID={`export-check-${variant}-destination-free`}
          style={theme.path}
        >{`ap21 ${variant} destination free: ${free[variant]}`}</Text>
      ))}
      <LineCard
        testID="export-check-fixture"
        lines={fixture}
        lineTestID={(index) => `export-check-fixture-${index}`}
      />
      {records.length > 0 && (
        <View style={[theme.directoryList, { marginTop: 16 }]}>
          {records.map((record) => (
            <RecordCard
              key={`export ${record.variant}/${record.entry}`}
              prefix={`export-check-${record.variant}-${record.entry}`}
              // Prefixed with "export " so rendered lines never collide with AP-2 import rows.
              tag={`export ${record.variant}/${record.entry}`}
              title={`${record.variant} · entry ${record.entry}`}
              rows={exportRows(record)}
            />
          ))}
        </View>
      )}
      <RunLog log={runner.log} />
    </Screen>
  );
}
