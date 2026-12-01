import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import { openInBaselineVerdict, openInTraceVerdict } from "./checks/openInPresentationTrace";
import {
  openViewerChecks,
  openViewerPayloadVerdict,
  openViewerVerdict,
} from "./checks/SharingOpenViewerChecks";
import type {
  CallbackRecord,
  OpenViewerKind,
  OpenViewerRecord,
  PresentationRecheck,
} from "./checks/SharingOpenViewerChecks";

const buttons = [
  ["open-viewer-check-pdf-run", "Open check: PDF (auto viewer)"],
  ["open-viewer-check-png-run", "Open check: PNG (auto viewer)"],
  ["open-viewer-check-html-run", "Open check: HTML (chooser, dismiss/reopen)"],
  ["open-viewer-check-presentation-run", "Recheck presentation"],
  ["open-viewer-check-cleanup", "Clean up"],
] as const;

const iosButtons = [
  ["open-viewer-check-ios-pdf", "Open PDF in Preview · AS-18"],
  ["open-viewer-check-ios-png", "Open image in Preview · AS-18"],
  ["open-viewer-check-ios-dismiss", "Open PDF, dismiss menu · AS-19"],
  ["open-viewer-check-ios-reopen", "Reopen PDF in Preview · AS-19"],
  ["open-viewer-check-ios-callbacks", "Check callback order · AS-18"],
  ["open-viewer-check-presentation-run", "Recheck presentation"],
  ["open-viewer-check-cleanup", "Clean up"],
] as const;

/**
 * AS-18 / AS-19 driver. The owned open-viewer fixtures are prepared when the screen mounts and
 * the ready rows render for the flow to await. The PDF and PNG fixtures each have exactly one
 * installed handler on the controlled target, so they auto-launch without a chooser (AS-18).
 * The HTML fixture has two installed handlers, so it shows a chooser a flow can dismiss and
 * reopen (AS-19). Clean up stays a button because its row is contract evidence.
 */
export function SharingOpenViewerChecksScreen(): React.JSX.Element {
  const [records, setRecords] = useState<Array<OpenViewerRecord>>([]);
  const [fixture, setFixture] = useState<Array<string>>(["open-viewer fixtures: preparing"]);
  const [rechecks, setRechecks] = useState<Array<PresentationRecheck>>([]);
  const [callbacks, setCallbacks] = useState<Array<CallbackRecord>>([]);
  const [running, setRunning] = useState(false);
  const [picking, setPicking] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (action: () => Promise<void>, viaOpen = false) => {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);

    if (viaOpen) {
      setPicking(true);
    }

    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setFixture([`open-viewer error: ${String(error)}`]);
      }
    } finally {
      inFlight.current = false;

      if (mounted.current) {
        setRunning(false);
        setPicking(false);
      }
    }
  };

  const runFixture = (action: () => Promise<Array<string>>) =>
    run(async () => {
      const lines = await action();

      if (mounted.current) {
        setFixture(lines);
      }
    });

  const runCheck = (kind: OpenViewerKind, expectedOutcome?: "handed-off" | "dismissed") =>
    run(async () => {
      await openViewerChecks.run(kind, expectedOutcome);

      if (mounted.current) {
        setRecords(openViewerChecks.getRecords());
      }
    }, true);

  const prepare = useEffectEvent(() => {
    void runFixture(() => openViewerChecks.prepare());
  });

  useEffect(() => {
    prepare();

    return () => {
      void openViewerChecks.cleanup();
    };
  }, []);

  const actions = {
    "open-viewer-check-pdf-run": () => runCheck("pdf"),
    "open-viewer-check-png-run": () => runCheck("png"),
    "open-viewer-check-html-run": () =>
      runCheck(
        "html",
        records.some((record) => record.kind === "html") ? "handed-off" : "dismissed",
      ),
    "open-viewer-check-presentation-run": () =>
      run(async () => {
        await openViewerChecks.recheckPresentation();

        if (mounted.current) {
          setRechecks(openViewerChecks.getRechecks());
        }
      }),
    "open-viewer-check-cleanup": () => runFixture(() => openViewerChecks.cleanup()),
  };

  const iosActions = {
    "open-viewer-check-ios-pdf": () => runCheck("pdf", "handed-off"),
    "open-viewer-check-ios-png": () => runCheck("png", "handed-off"),
    "open-viewer-check-ios-dismiss": () => runCheck("pdf", "dismissed"),
    "open-viewer-check-ios-reopen": () => runCheck("pdf", "handed-off"),
    "open-viewer-check-ios-callbacks": () =>
      run(() => {
        openViewerChecks.checkCallbacks();

        if (mounted.current) {
          setCallbacks(openViewerChecks.getCallbackRecords());
        }

        return Promise.resolve();
      }),
    "open-viewer-check-presentation-run": actions["open-viewer-check-presentation-run"],
    "open-viewer-check-cleanup": actions["open-viewer-check-cleanup"],
  };

  const isIOS = Platform.OS === "ios";
  const latest = records[0];
  const trace = records.find((record) => record.trace !== undefined)?.trace;

  const rows = isIOS
    ? iosButtons.map(([testID, label]) => [testID, label, iosActions[testID]] as const)
    : buttons.map(([testID, label]) => [testID, label, actions[testID]] as const);

  return (
    <Screen
      route="SharingOpenViewerChecks"
      title="AS-18 / AS-19 · Open viewer, dismiss and reopen"
      meta={picking ? "opening…" : running ? "working…" : "fixture owned"}
    >
      <Text style={theme.note}>
        {isIOS
          ? "Open the owned PDF and image in Preview. Dismiss the PDF Open In menu, then reopen and select Preview. Each action checks the result and unchanged original."
          : "Open the owned PDF and PNG in their sole installed viewers. Open the HTML chooser, dismiss it, then reopen and choose a viewer."}
      </Text>
      <View style={theme.buttonGrid}>
        {rows.map(([testID, label, onPress]) => (
          <Pressable
            key={testID}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ disabled: running }}
            disabled={running}
            onPress={onPress}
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
      <Text testID="open-viewer-check-trace-baseline" style={styles.log}>
        open trace baseline:{" "}
        {openViewerChecks.baseline === undefined
          ? "pending"
          : openInBaselineVerdict(openViewerChecks.baseline)}
      </Text>
      {trace !== undefined && (
        <Text testID="open-viewer-check-trace-summary" style={styles.log}>
          open trace: {openInTraceVerdict(trace)}
        </Text>
      )}
      {(isIOS || latest?.expectedOutcome !== undefined) && (
        <Text testID="open-viewer-check-latest" style={styles.log}>
          open-viewer latest:{" "}
          {latest === undefined
            ? "pending"
            : `${latest.kind}/${latest.entry} ${latest.result} ${openViewerVerdict(latest)}`}
        </Text>
      )}
      {fixture.map((line, index) => (
        <Text
          key={line}
          testID={`open-viewer-check-fixture-${index}`}
          selectable
          style={styles.log}
        >
          {line}
        </Text>
      ))}
      {callbacks.map((record) => (
        <View
          key={record.entry}
          testID={`open-viewer-check-callbacks-${record.entry}`}
          style={styles.record}
        >
          <Text testID={`open-viewer-check-callbacks-${record.entry}-summary`} style={styles.log}>
            callbacks/{record.entry} summary: {record.summary}
          </Text>
          <Text testID={`open-viewer-check-callbacks-${record.entry}-request`} style={styles.log}>
            callbacks/{record.entry} request: {record.request} expected {record.expectedOutcome}
          </Text>
          <Text
            testID={`open-viewer-check-callbacks-${record.entry}-sequence`}
            selectable
            style={styles.log}
          >
            callbacks/{record.entry} sequence: {record.sequence}
          </Text>
        </View>
      ))}
      {rechecks.map((recheck) => (
        <View key={recheck.entry} style={styles.record}>
          <Text
            testID={`open-viewer-check-presentation-${recheck.entry}-summary`}
            style={styles.log}
          >
            presentation/{recheck.entry} summary:{" "}
            {recheck.lifetime.operations === 0 &&
            recheck.lifetime.sessions === 0 &&
            recheck.lifetime.leases === 0 &&
            !recheck.held
              ? "ok"
              : "fail: lifetime"}
          </Text>
          <Text
            testID={`open-viewer-check-presentation-${recheck.entry}-held`}
            selectable
            style={styles.log}
          >
            presentation/{recheck.entry} held: {String(recheck.held)}
          </Text>
          <Text selectable style={styles.log}>
            presentation/{recheck.entry} lifetime: {JSON.stringify(recheck.lifetime)}
          </Text>
        </View>
      ))}
      {records.map((record) => {
        const prefix = `open-viewer-check-${record.kind}-${record.entry}`;
        const tag = `${record.kind}/${record.entry}`;

        const fields: Array<[string, string]> = [
          ["result", record.result],
          ["settlements", String(record.settlements)],
          ["error", record.errorCode],
          ["activity", record.activity],
          ["presentation held", String(record.presentationHeld)],
          ["original intact", String(record.originalIntact)],
          ["original hash unchanged", String(record.originalHashUnchanged)],
          ["content uri", record.contentUri],
        ];

        return (
          <View key={tag} testID={prefix} style={styles.record}>
            {record.expectedOutcome !== undefined && (
              <Text testID={`${prefix}-summary`} style={styles.log}>
                {tag} summary: {openViewerVerdict(record)}
              </Text>
            )}
            {record.trace !== undefined && (
              <Text testID={`${prefix}-trace-details`} selectable style={styles.log}>
                {tag} trace: {JSON.stringify(record.trace)}
              </Text>
            )}
            <Text testID={`${prefix}-payload-summary`} style={styles.log}>
              {tag} payload summary: {openViewerPayloadVerdict(record)}
            </Text>
            <Text testID={`${prefix}-payload-details`} selectable style={styles.log}>
              {tag} payload: {JSON.stringify(record.presentation) ?? "missing"}
            </Text>
            {/* `<kind>/<entry>` prefixes keep every rendered line globally unique. */}
            {fields.map(([field, value]) => (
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
      })}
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
