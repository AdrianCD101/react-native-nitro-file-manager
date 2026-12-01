import React, { useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { inPlaceCopyChecks } from "./checks/PickerInPlaceCopyChecks";
import type { InPlaceCopyRecord } from "./checks/PickerInPlaceCopyChecks";
import { LineCard, RecordCard, RunLog } from "./ResultRows";
import { useFixtureLifecycle } from "./useFixtureLifecycle";
import { usePickerRunner } from "./usePickerRunner";

function recordRows(record: InPlaceCopyRecord): Array<[string, string]> {
  return [
    ["result", record.result],
    ["folder", record.folder],
    ["copy", record.copy],
    ["copy matches", String(record.copyMatches)],
    ["self copy", record.selfCopy],
    ["fixture removed", String(record.fixtureRemoved)],
    ["verdict", record.verdict],
  ];
}

/** AP-23: copy a folder picked in place, whose parent lies outside its grant. */
export function InPlaceCopyScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning, isPicking } = runner;
  const [fixture, setFixture] = useState<Array<string>>([]);
  const [records, setRecords] = useState<Array<InPlaceCopyRecord>>([]);

  useFixtureLifecycle({
    prepare: () => inPlaceCopyChecks.prepare(),
    cleanup: () => inPlaceCopyChecks.cleanup(),
    onLines: setFixture,
    run,
    mounted,
  });

  const runCheck = async (): Promise<Array<string>> => {
    const record = await inPlaceCopyChecks.run(pick);

    if (mounted.current) {
      setRecords(inPlaceCopyChecks.getRecords());
    }

    return [
      `entry ${record.entry}: ${record.result} · ${record.folder}`,
      `copy=${record.copy} matches=${record.copyMatches} self copy=${record.selfCopy}`,
      `fixture removed=${record.fixtureRemoved} · ${record.verdict}`,
    ];
  };

  const summary =
    records.length > 0 && records.every((record) => record.verdict === "PASS") ? "PASS" : "FAIL";

  return (
    <Screen
      route="PickerInPlaceCopy"
      title="AP-23 copy a picked folder"
      meta={isPicking ? "picking…" : isRunning ? "working…" : "fixture owned"}
    >
      <Text style={theme.note}>
        First make an empty folder outside this app in Files, for example under On My iPhone or
        iCloud Drive. Pick it here. The driver writes ap23-a.txt and ap23-nested/ap23-b.txt into it,
        copies the picked folder into this app, checks the copy, checks that copying the folder into
        itself rejects invalidArgument, and removes what it wrote. Run it on a physical iPhone: only
        a device enforces the grant on the folder&apos;s parent.
      </Text>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Pick an empty folder and copy it"
          testID="in-place-copy-run"
          disabled={isRunning}
          onPress={() => run("Copy a picked folder", runCheck)}
        />
      </View>
      <LineCard
        testID="in-place-copy-fixture"
        lines={[...fixture, `summary: ${summary}`]}
        lineTestID={(index) => `in-place-copy-fixture-${index}`}
      />
      {records.length > 0 && (
        <View style={[theme.directoryList, { marginTop: 16 }]}>
          {records.map((record) => (
            <RecordCard
              key={record.entry}
              prefix={`in-place-copy-${record.entry}`}
              tag={String(record.entry)}
              title={`entry ${record.entry} · ${record.verdict}`}
              rows={recordRows(record)}
            />
          ))}
        </View>
      )}
      <RunLog log={runner.log} />
    </Screen>
  );
}
