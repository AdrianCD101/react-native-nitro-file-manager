import React, { useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import { ActionButton } from "../navigation/ActionButton";
import { NavLinks } from "../navigation/NavLinks";
import { pickerTestRoutes } from "../navigation/routes";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { cloudChecks } from "./checks/CloudAccessChecks";
import { checkCompetingPick } from "./checks/PickerCompetitionCheck";
import { PickerCopyChecks } from "./checks/PickerCopyChecks";
import { dismissalChecks } from "./checks/PickerDismissalChecks";
import type { DismissalKind, DismissalRecord, PickOutcome } from "./checks/PickerDismissalChecks";
import { registrationChecks } from "./checks/PickerRegistrationChecks";
import { retentionChecks } from "./checks/PickerRetentionChecks";
import { tokenChecks } from "./checks/PickerTokenChecks";
import { checkMalformedFilters, checkPreAborted } from "./checks/PickerValidationChecks";
import { RecordCard, RunLog } from "./ResultRows";
import { usePickerRunner } from "./usePickerRunner";
import type { PickerAction } from "./usePickerRunner";

const pickerActionLabels = [
  "Pick file (copy)",
  "Pick files (copy)",
  "Pick file (open)",
  "Pick images",
  "Pick directory",
  "Export last copy",
  "List picked directory",
  "Create in picked directory",
  "Pick from picked directory",
  "Persist picked directory",
  "Restore last token",
  "Forget last token",
] as const;

const commonCheckLabels = [
  "Prepare multi-import fixtures (AP-3/4)",
  "Prepare directory and MIME fixtures (AP-7/8)",
  "Import same-name pair (AP-3)",
  "Import next same-name report (AP-3)",
  "Verify copies are isolated (AP-3)",
  "Edit and remove a copy, originals intact (AP-4)",
  "Clean up multi-import fixtures (AP-3/4)",
] as const;

const iosCheckLabels = [
  "Import a copy to survive restart (AP-10)",
  "Verify copies survived restart (AP-10)",
  "Clean up restart copies (AP-10)",
  "Prepare a folder to persist (AP-11)",
  "Persist folder and save its token (AP-11)",
  "Verify a forgotten token rejects (AP-11)",
  "Malformed and unknown tokens reject (AP-12)",
  "Clean up persisted folder (AP-11)",
  "Persist the same source twice (AP-13)",
  "Verify registrations are independent (AP-13)",
  "Remove source, restore fails, recreate (AP-14)",
  "Clean up registrations (AP-13/14)",
  "Held objects outlive forget (AP-15)",
  "Competing pick rejects (AP-16)",
  "Pre-aborted calls cancel (AP-17)",
  "Malformed filters reject (AP-18)",
  "Save iCloud test token",
  "Run iCloud held access",
  "Verify forgotten iCloud token",
] as const;

const dismissCheckLabels = [
  ["Dismiss check: single file", "single"],
  ["Dismiss check: multiple files", "multiple"],
  ["Dismiss check: directory", "directory"],
] as const satisfies ReadonlyArray<readonly [string, DismissalKind]>;

type CopyCheckLabel = (typeof commonCheckLabels)[number] | (typeof iosCheckLabels)[number];

const copyCheckLabels =
  Platform.OS === "ios" ? [...commonCheckLabels, ...iosCheckLabels] : commonCheckLabels;

const describeFile = async (file: File): Promise<Array<string>> => {
  const size = file.size;

  const lines = [
    file.uri,
    `${file.basename} · ${file.type ?? "unknown type"} · ${size ?? "?"} bytes`,
  ];

  // Large-cloud checks must not trigger another whole-file read just for the log.
  if (size === undefined || size > 4096) {
    return [...lines, "text preview skipped: file is larger than 4 KiB or size is unknown"];
  }

  try {
    const text = await file.text();
    lines.push(`text: ${text.length > 60 ? `${text.slice(0, 60)}…` : text}`);
  } catch (error) {
    lines.push(`text(): ${error instanceof Error ? error.message : String(error)}`);
  }

  return lines;
};

const describeDirectory = async (picked: Directory): Promise<Array<string>> => {
  const children = await picked.list();

  return [
    picked.uri,
    `${children.length} children`,
    ...children
      .slice(0, 6)
      .map((child) => `${child.isDirectory ? "dir " : "file"} ${child.basename}`),
  ];
};

/**
 * Manual checklist for Phase 7: the system chooser cannot be driven by the harness, so each
 * button exercises one pick path and reports what came back. Numbered AP drivers with their own
 * fixtures live on their own screens.
 */
export function PickersScreen(): React.JSX.Element {
  const runner = usePickerRunner();
  const { run, pick, mounted, report, isRunning, isPicking, cancelPick } = runner;
  const [directory, setDirectory] = useState<Directory | undefined>();
  const [token, setToken] = useState<string | undefined>();
  const [lastCopy, setLastCopy] = useState<File | undefined>();
  const [dismissalRecords, setDismissalRecords] = useState<Array<DismissalRecord>>([]);
  const copyChecks = useRef<PickerCopyChecks | undefined>(undefined);

  const getCopyChecks = (): PickerCopyChecks => {
    copyChecks.current ??= new PickerCopyChecks();

    return copyChecks.current;
  };

  /** Keep the app's token in durable storage, separate from the library's registration. */
  const tokenFile = FileSystem.createFile(`${FileSystem.documentDirectory}picker-token.txt`);

  const readToken = async (): Promise<string | undefined> => {
    const saved = token ?? (tokenFile.exists ? await tokenFile.text() : undefined);

    if (mounted.current) {
      setToken(saved);
    }

    return saved;
  };

  const actions = {
    "Pick file (copy)": async () => {
      const file = await pick((signal) => Picker.pickFile({ signal }));

      if (file !== undefined) {
        getCopyChecks().rememberCopies([file]);

        if (mounted.current) {
          setLastCopy(file);
        }
      }

      return file === undefined ? ["dismissed"] : describeFile(file);
    },
    "Pick files (copy)": async () => {
      const files = await pick((signal) => Picker.pickFiles({ mode: "copy", signal }));
      getCopyChecks().rememberCopies(files);

      if (files.length === 0) {
        return ["dismissed"];
      }

      if (mounted.current) {
        setLastCopy(files.at(-1));
      }

      const lines = [`${files.length} cache copies; compare duplicate basenames and distinct URIs`];

      for (const file of files) {
        lines.push(...(await describeFile(file)));
      }

      return lines;
    },
    "Pick file (open)": async (onProgress) => {
      const file = await pick((signal) => Picker.pickFile({ mode: "open", signal }));

      if (file === undefined) {
        return ["dismissed"];
      }

      const lines = await describeFile(file);
      onProgress(lines);
      await file.writeText(`edited by nitro at ${new Date().toISOString()}\n`, { append: true });
      lines.push("appended a line; check the source app");

      return lines;
    },
    "Pick images": async () => {
      const files = await pick((signal) => Picker.pickFiles({ types: ["image/*"], signal }));
      getCopyChecks().rememberCopies(files);

      return files.length === 0
        ? ["dismissed"]
        : files.flatMap((file) => [
            file.uri,
            `${file.basename} · ${file.type ?? "unknown type"} · ${file.size ?? "?"} bytes`,
          ]);
    },
    "Export last copy": async (onProgress) => {
      const source = lastCopy;

      if (source === undefined) {
        return ["pick a file (copy) first; the export offers that cache copy"];
      }

      onProgress([`exporting ${source.basename} (${source.size ?? "?"} bytes)`]);

      const exported = await pick((signal) =>
        Picker.exportFile(source, { suggestedName: `nitro-export-${source.basename}`, signal }),
      );

      if (exported === undefined) {
        return ["dismissed; source copy unchanged"];
      }

      const lines = await describeFile(exported);
      lines.push(
        `source still present: ${source.exists}`,
        "destination is opened in place; Persist picked directory does not cover it",
      );

      return lines;
    },
    "Pick directory": async () => {
      const picked = await pick((signal) => Picker.pickDirectory({ signal }));

      if (picked === undefined) {
        return ["dismissed"];
      }

      if (mounted.current) {
        setDirectory(picked);
      }

      return describeDirectory(picked);
    },
    "List picked directory": async () => {
      if (directory === undefined) {
        return ["pick or restore a directory first"];
      }

      return describeDirectory(directory);
    },
    "Create in picked directory": async () => {
      if (directory === undefined) {
        return ["pick or restore a directory first"];
      }

      const child = directory.createFile(`nitro-${new Date().getTime()}.txt`);
      let back: string;

      try {
        await child.writeText("created by react-native-nitro-file-manager");
        back = await child.text();
      } finally {
        await child.remove({ idempotent: true });
      }

      return [child.uri, `round trip: ${back}`, "removed again"];
    },
    "Pick from picked directory": async () => {
      if (directory === undefined) {
        return ["pick or restore a directory first"];
      }

      const file = await pick((signal) => Picker.pickFile({ initialDirectory: directory, signal }));

      return file === undefined ? ["dismissed"] : describeFile(file);
    },
    "Persist picked directory": async () => {
      if (directory === undefined) {
        return ["pick or restore a directory first"];
      }

      if ((await readToken()) !== undefined) {
        return ["this demo saves one registration; use Forget last token before persisting again"];
      }

      const persisted = await Picker.persist(directory);

      if (mounted.current) {
        setToken(persisted);
      }

      try {
        await tokenFile.writeText(persisted);
      } catch (error) {
        report(
          "Token file was not saved",
          [
            persisted,
            "registration is still held in memory; use Forget last token before leaving the app",
          ],
          true,
        );
        throw error;
      }

      return [persisted, `saved to ${tokenFile.uri}`, "kill and relaunch, then restore"];
    },
    "Restore last token": async () => {
      const saved = await readToken();

      if (saved === undefined) {
        return ["persist a directory first"];
      }

      const restored = await Picker.restore(saved);

      if (!restored.isDirectory) {
        return [restored.uri, "restored a file, expected a directory"];
      }

      if (mounted.current) {
        setDirectory(restored);
      }

      return describeDirectory(restored);
    },
    "Forget last token": async () => {
      const saved = await readToken();

      if (saved === undefined) {
        return ["no saved registration to forget"];
      }

      await Picker.forget(saved);

      try {
        await tokenFile.remove({ idempotent: true });
      } catch (error) {
        report(
          "Saved token file cleanup failed",
          [
            tokenFile.uri,
            "registration is forgotten; retry Forget last token to remove the stale file",
          ],
          true,
        );
        throw error;
      }

      if (mounted.current) {
        setToken(undefined);
      }

      return [
        "registration forgotten; saved token file removed",
        `forgotten token (manual notFound check only): ${saved}`,
        directory === undefined
          ? "no directory is held in this process"
          : "directory still held; use List picked directory or Create in picked directory",
      ];
    },
  } satisfies Record<(typeof pickerActionLabels)[number], PickerAction>;

  const runDismissalCheck = async (kind: DismissalKind): Promise<Array<string>> => {
    const starters: Record<DismissalKind, () => Promise<PickOutcome>> = {
      single: () => pick((signal) => Picker.pickFile({ signal })),
      multiple: () => pick((signal) => Picker.pickFiles({ mode: "copy", signal })),
      directory: () => pick((signal) => Picker.pickDirectory({ signal })),
    };

    const record = await dismissalChecks.run(kind, starters[kind]);

    if (mounted.current) {
      setDismissalRecords(dismissalChecks.getRecords());
    }

    return [
      `entry ${record.entry}: result=${record.result}`,
      `settlements=${record.settlements} error=${record.errorCode}`,
      `imports before=${record.importsBefore} after=${record.importsAfter}`,
      `staging empty=${record.stagingEmpty}`,
      "Cancel the system chooser to exercise AP-1 (dismiss each chooser); a real selection also records here.",
    ];
  };

  const copyCheckActions = {
    "Prepare multi-import fixtures (AP-3/4)": () => getCopyChecks().prepare(),
    "Prepare directory and MIME fixtures (AP-7/8)": () => getCopyChecks().prepareBrowseFixtures(),
    "Import same-name pair (AP-3)": () => getCopyChecks().importPair(pick),
    "Import next same-name report (AP-3)": () => getCopyChecks().importReport(pick),
    "Verify copies are isolated (AP-3)": () => getCopyChecks().verify(),
    "Edit and remove a copy, originals intact (AP-4)": (onProgress) =>
      getCopyChecks().editAndRemove(onProgress),
    "Clean up multi-import fixtures (AP-3/4)": () => getCopyChecks().cleanup(),
    "Import a copy to survive restart (AP-10)": () => retentionChecks.importCopy(pick),
    "Verify copies survived restart (AP-10)": () => retentionChecks.verify(),
    "Clean up restart copies (AP-10)": () => retentionChecks.cleanup(),
    "Prepare a folder to persist (AP-11)": () => tokenChecks.prepare(),
    "Persist folder and save its token (AP-11)": () => tokenChecks.saveReplay(),
    "Verify a forgotten token rejects (AP-11)": () => tokenChecks.verifyForgotten(),
    "Malformed and unknown tokens reject (AP-12)": (onProgress) =>
      tokenChecks.invalidTokens(onProgress),
    "Clean up persisted folder (AP-11)": () => tokenChecks.cleanup(),
    "Persist the same source twice (AP-13)": (onProgress) => registrationChecks.prepare(onProgress),
    "Verify registrations are independent (AP-13)": () => registrationChecks.verify(),
    "Remove source, restore fails, recreate (AP-14)": (onProgress) =>
      registrationChecks.sourceRecovery(onProgress),
    "Clean up registrations (AP-13/14)": () => registrationChecks.cleanup(),
    "Held objects outlive forget (AP-15)": (onProgress) =>
      registrationChecks.liveAfterForget(onProgress),
    "Competing pick rejects (AP-16)": () => pick(checkCompetingPick),
    "Pre-aborted calls cancel (AP-17)": () => checkPreAborted(),
    "Malformed filters reject (AP-18)": () => checkMalformedFilters(),
    "Save iCloud test token": () => cloudChecks.prepare(directory),
    "Run iCloud held access": async (onProgress) => {
      const lines = await cloudChecks.heldAccess(directory, onProgress);

      if (mounted.current) {
        setToken(undefined);
      }

      return lines;
    },
    "Verify forgotten iCloud token": () => cloudChecks.verifyForgotten(),
  } satisfies Record<CopyCheckLabel, PickerAction>;

  return (
    <Screen
      route="Pickers"
      title="Pickers"
      meta={isPicking ? "picking / importing…" : isRunning ? "working…" : "manual checklist"}
    >
      <NavLinks title="QA driver screens" routes={pickerTestRoutes} />

      <Text style={theme.note}>
        Copy imports on both platforms. Open appends a marker to the original: choose a disposable
        writable text file. Successful copies stay in cache until you remove them or the OS clears
        it.
      </Text>
      <Text style={theme.note}>
        The chooser may cover Cancel. After selecting a large cloud file, cancel here while import
        is still pending. There is no byte-progress API. Race, failure, and grant-release checks
        need a test driver or native instrumentation.
      </Text>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Cancel current pick / import"
          disabled={!isPicking}
          onPress={() => {
            if (!cancelPick()) {
              return;
            }

            report("Cancel current pick / import", [
              "abort requested; a result already committed by native can still be delivered",
            ]);
          }}
        />
        {pickerActionLabels.map((title) => (
          <ActionButton
            key={title}
            title={title}
            disabled={isRunning}
            onPress={() => run(title, actions[title])}
          />
        ))}
      </View>

      <Text accessibilityRole="header" style={theme.sectionTitle}>
        AP-1 / P6 dismissal checks
      </Text>
      <Text style={theme.note}>
        Cancel the system chooser for each kind, twice, to exercise re-entry. Each run records the
        exact result, settlement count, error code, import count before/after and staging emptiness
        below.
      </Text>
      <View style={theme.buttonGrid}>
        {dismissCheckLabels.map(([title, kind]) => (
          <ActionButton
            key={title}
            title={title}
            testID={`dismiss-check-${kind}-run`}
            disabled={isRunning}
            onPress={() => run(title, () => runDismissalCheck(kind))}
          />
        ))}
      </View>
      {dismissalRecords.length > 0 && (
        <View style={theme.directoryList}>
          {dismissalRecords.map((record) => (
            // Every line is prefixed with `<kind>/<entry>` so its full rendered text is globally
            // unique across every entry ever run this session; a flat `text` selector matches it.
            <RecordCard
              key={`${record.kind}-${record.entry}`}
              prefix={`dismiss-check-${record.kind}-${record.entry}`}
              tag={`${record.kind}/${record.entry}`}
              title={`${record.kind} · entry ${record.entry}`}
              rows={[
                ["result", record.result],
                ["settlements", String(record.settlements)],
                ["error", record.errorCode],
                ["imports before", String(record.importsBefore)],
                ["imports after", String(record.importsAfter)],
                ["imports unchanged", String(record.importsUnchanged)],
                ["staging empty", String(record.stagingEmpty)],
              ]}
            />
          ))}
        </View>
      )}

      <Text accessibilityRole="header" style={[theme.sectionTitle, { marginTop: 24 }]}>
        AP-3/4 copy checks
      </Text>
      <Text style={theme.note}>
        Prepare disposable sandbox fixtures, then import the pair twice and the next report four
        times. Verify AP-3 before running AP-4. These checks compare SHA-256 hashes and text, but do
        not cover external-provider permissions or staging cleanup. Clean up before reloading: this
        panel tracks its files only for the current session.
      </Text>
      {Platform.OS === "ios" && (
        <Text style={theme.note}>
          AP-10 uses a separate durable ledger. Import ap2-fixtures/report.txt, restart the app,
          verify the retained copy, import the same source again, then verify and clean up AP-10.
        </Text>
      )}
      <View style={theme.buttonGrid}>
        {copyCheckLabels.map((title) => (
          <ActionButton
            key={title}
            title={title}
            testID={`picker-check-${title}`}
            disabled={isRunning}
            onPress={() => run(title, copyCheckActions[title])}
          />
        ))}
      </View>
      <RunLog log={runner.log} />
    </Screen>
  );
}
