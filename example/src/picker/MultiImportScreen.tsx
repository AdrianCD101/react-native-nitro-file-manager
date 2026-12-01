import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { multiImportChecks } from "./checks/PickerMultiImportChecks";
import type { MultiRecord } from "./checks/PickerMultiImportChecks";
import { LineCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

const entryLabels = [
  ["Import AP-3 pair (run 1)", 1],
  ["Import AP-3 pair (run 2)", 2],
] as const satisfies ReadonlyArray<readonly [string, 1 | 2]>;

/** `multi/<entry> <field>: <value>` rows, oldest first, matching the AP-2/AP-21 tag convention. */
function multiRecordLines(record: MultiRecord): Array<string> {
  const tag = `multi/${record.entry}`;

  return [
    `${tag} result: ${record.result}`,
    `${tag} settlements: ${record.settlements}`,
    `${tag} error: ${record.errorCode}`,
    `${tag} count: ${record.count}`,
    `${tag} basenames ok: ${String(record.basenamesOk)}`,
    `${tag} distinct uris: ${String(record.distinctUris)}`,
    `${tag} distinct parents: ${String(record.distinctParents)}`,
    `${tag} first match: ${String(record.firstMatch)}`,
    `${tag} second match: ${String(record.secondMatch)}`,
    `${tag} imports delta: ${record.importsDelta}`,
    `${tag} staging empty: ${String(record.stagingEmpty)}`,
    `${tag} originals intact: ${String(record.originalsIntact)}`,
    `${tag} prior copies intact: ${String(record.priorCopiesIntact)}`,
  ];
}

/** AP-3 / P1 multi, P4: multi-import and duplicate-name isolation. */
export function MultiImportScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking } = runner;
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [entryLines, setEntryLines] = useState<Record<1 | 2, Array<string>>>({ 1: [], 2: [] });
  const [verify, setVerify] = useState<Array<string>>([]);

  useFixtureLifecycle({
    prepare: () => multiImportChecks.prepare(),
    cleanup: () => multiImportChecks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runEntry = async (entry: 1 | 2): Promise<Array<string>> => {
    const lines = multiRecordLines(await multiImportChecks.run(entry, pick));

    if (mounted.current) {
      setEntryLines((previous) => ({ ...previous, [entry]: lines }));
    }

    return lines;
  };

  const runVerify = async (): Promise<Array<string>> => {
    const lines = await multiImportChecks.verify();

    if (mounted.current) {
      setVerify(lines);
    }

    return lines;
  };

  return (
    <Screen
      route="PickerMultiImport"
      title="AP-3 / P1 multi, P4 multi-import checks"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : "fixture owned"}
    >
      <Text style={theme.note}>
        Two owned report.txt fixtures with different bytes are prepared when this screen opens, both
        exposed as direct Harness root aliases (Android only), and removed when it closes. Import
        both together in one multi-select, twice, then verify four distinct copies and that the
        second run never overwrote the first.
      </Text>
      <View style={theme.buttonGrid}>
        {entryLabels.map(([title, entry]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`multi-check-entry-${entry}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runEntry(entry))}
          />
        ))}
        <ActionButton
          title="Verify AP-3 pair copies"
          testID="multi-check-verify"
          disabled={isRunning}
          onPress={() => run("Verify AP-3 pair copies", runVerify)}
        />
      </View>
      <LineCard
        testID="multi-check-fixture"
        lines={fixture}
        lineTestID={(index) => `multi-check-fixture-${index}`}
      />
      {([1, 2] as const).map((entry) => (
        <View key={entry} style={{ marginTop: 16 }}>
          <LineCard testID={`multi-check-entry-${entry}`} lines={entryLines[entry]} />
        </View>
      ))}
      <View style={{ marginTop: 16 }}>
        <LineCard testID="multi-check-verify-result" lines={verify} />
      </View>
      <RunLog log={runner.log} />
    </Screen>
  );
}
