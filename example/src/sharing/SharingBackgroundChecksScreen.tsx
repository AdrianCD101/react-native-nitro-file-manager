import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { FileSystem } from "react-native-nitro-file-manager";

import { Screen } from "../navigation/Screen";
import { colors, theme } from "../theme";
import {
  sharingBackgroundChecks,
  summaryOfBackground,
  summaryOfRetry,
} from "./checks/SharingBackgroundChecks";

type ButtonID =
  | "background-check-reset"
  | "background-check-start"
  | "background-check-inspect"
  | "background-check-retry"
  | "background-check-cleanup";

const buttons: Array<[ButtonID, string]> = [
  ["background-check-reset", "Start new run · AS-14"],
  ["background-check-start", "Arm and share before Home"],
  ["background-check-inspect", "Inspect after return"],
  ["background-check-retry", "Fresh share after return"],
  ["background-check-cleanup", "Clean up"],
];

const row = (label: string, value: string | number | boolean) => `${label}: ${String(value)}`;

export function SharingBackgroundChecksScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [fixture, setFixture] = useState<Array<string>>(["background fixture: preparing"]);
  const [running, setRunning] = useState(true);
  const mounted = useRef(true);

  const refresh = () => {
    if (mounted.current) {
      setTick((value) => value + 1);
    }
  };

  const onRefresh = useEffectEvent(() => {
    refresh();
  });

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = sharingBackgroundChecks.subscribe(() => onRefresh());
    void sharingBackgroundChecks.prepare().then(
      (lines) => {
        if (mounted.current) {
          setFixture(lines);
        }

        if (mounted.current) {
          setRunning(false);
        }

        onRefresh();
      },
      (cause: unknown) => {
        if (mounted.current) {
          setFixture([`background error: ${String(cause)}`]);
        }

        if (mounted.current) {
          setRunning(false);
        }

        onRefresh();
      },
    );

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, []);

  const run = (action: () => Promise<void> | void) => {
    if (running) {
      return;
    }

    setRunning(true);
    void Promise.resolve(action()).finally(() => {
      if (mounted.current) {
        setRunning(false);
      }

      refresh();
    });
  };

  const actions: Record<ButtonID, () => Promise<void> | void> = {
    "background-check-reset": () => sharingBackgroundChecks.reset(),
    "background-check-start": () => sharingBackgroundChecks.startBackground(),
    "background-check-inspect": () => sharingBackgroundChecks.inspectBackground(),
    "background-check-retry": () => sharingBackgroundChecks.startRetry(),
    "background-check-cleanup": () => sharingBackgroundChecks.cleanup(),
  };

  const background = sharingBackgroundChecks.getBackground();
  const retry = sharingBackgroundChecks.getRetry();
  const backgroundVerdict = `background hard verdict: result=${background.result}; message=${background.message || "none"}; settlements=${background.settlements}; attempts=${background.presentationAttempts}; noPresentation=${background.presentationAbsent}; late=${background.latePresentationAttempts}; batch=${background.batchRemoved}; gate=${background.gateFree}`;
  const retryVerdict = `retry hard verdict: result=${retry.result}; settlements=${retry.settlements}; attempts=${retry.presentationAttempts}; gate=${retry.gateFree}; source=${retry.sourceIntact}`;
  const cleanupVerdict = `background cleanup sources absent: ${String(!fixtureDirectoryExists())}`;

  const disabled =
    running ||
    background.phase === "arming" ||
    background.phase === "armed" ||
    background.phase === "inspecting" ||
    retry.phase === "presenting";

  return (
    <Screen
      route="SharingBackgroundChecks"
      title="AS-14 · Background release"
      meta={running ? "working…" : disabled ? "presenting…" : "fixture owned"}
      header={
        <>
          <View style={theme.buttonGrid}>
            {buttons.map(([id, title]) => (
              <Pressable
                key={id}
                testID={id}
                accessibilityRole="button"
                accessibilityState={{ disabled: disabled && id !== "background-check-inspect" }}
                disabled={disabled && id !== "background-check-inspect"}
                onPress={() => run(actions[id])}
                style={({ pressed }) => [
                  styles.button,
                  disabled && id !== "background-check-inspect" && theme.buttonDisabled,
                  pressed && theme.buttonPressed,
                ]}
              >
                <Text style={theme.buttonText}>{title}</Text>
              </Pressable>
            ))}
          </View>
          <Text testID="background-check-latest" selectable style={styles.summary}>
            {sharingBackgroundChecks.latestLine()}
          </Text>
          <Text testID="background-check-summary-all" selectable style={styles.summary}>
            background summary: {sharingBackgroundChecks.summaryAll(running)}
          </Text>
          <View
            accessible
            testID="background-check-background-summary-header"
            accessibilityLabel={`background/1 summary: ${summaryOfBackground(sharingBackgroundChecks.getBackground())}`}
            style={styles.summary}
          >
            <Text selectable style={styles.summaryText}>
              background/1 summary: {summaryOfBackground(sharingBackgroundChecks.getBackground())}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-fixture-ready-header"
            accessibilityLabel={fixture[0] ?? "background fixture: preparing"}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              {fixture[0] ?? "background fixture: preparing"}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-phase-header"
            accessibilityLabel={`background phase: ${background.phase}`}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              background phase: {background.phase}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-retry-summary-header"
            accessibilityLabel={`retry/1 summary: ${summaryOfRetry(sharingBackgroundChecks.getRetry())}`}
            style={styles.summary}
          >
            <Text selectable style={styles.summaryText}>
              retry/1 summary: {summaryOfRetry(sharingBackgroundChecks.getRetry())}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-hard-verdict"
            accessibilityLabel={backgroundVerdict}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              {backgroundVerdict}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-retry-verdict"
            accessibilityLabel={retryVerdict}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              {retryVerdict}
            </Text>
          </View>
          <View
            accessible
            testID="background-check-cleanup-header"
            accessibilityLabel={cleanupVerdict}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              {cleanupVerdict}
            </Text>
          </View>
        </>
      }
    >
      <Text style={theme.note}>
        Arm the held preparation, press Home, then launch this app again. The native observer must
        release the held share while Home is in front; it must reject once with invalidArgument,
        show no sheet over Home, and remain settled after return. A fresh share then presents and is
        dismissed once.
      </Text>
      {fixture.map((line, index) => (
        <Text key={line} testID={`background-check-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="background-check-phase" selectable style={styles.log}>
        background phase: {background.phase}
      </Text>
      <Text testID="background-check-hold-state" selectable style={styles.log}>
        {row("background hold state", background.holdState)}
      </Text>
      <Text testID="background-check-arm" selectable style={styles.log}>
        {row("background arm", background.backgroundArm)}
      </Text>
      <Text testID="background-check-result" selectable style={styles.log}>
        {row("background result", background.result)}
      </Text>
      <Text testID="background-check-message" selectable style={styles.log}>
        {row("background message", background.message || "none")}
      </Text>
      <Text testID="background-check-settlements" selectable style={styles.log}>
        {row("background settlements", background.settlements)}
      </Text>
      <Text testID="background-check-presentation-attempts" selectable style={styles.log}>
        {row("background presentation attempts", background.presentationAttempts)}
      </Text>
      <Text testID="background-check-presentation-absent" selectable style={styles.log}>
        {row("background no presentation", background.presentationAbsent)}
      </Text>
      <Text testID="background-check-late-presentation" selectable style={styles.log}>
        {row("background late presentation attempts", background.latePresentationAttempts)}
      </Text>
      <Text testID="background-check-batch-removed" selectable style={styles.log}>
        {row("background batch removed", background.batchRemoved)}
      </Text>
      <Text testID="background-check-gate-free" selectable style={styles.log}>
        {row("background gate free", background.gateFree)}
      </Text>
      <View
        accessible
        testID="background-check-background-summary"
        accessibilityLabel={`background/1 summary: ${summaryOfBackground(background)}`}
        style={styles.summary}
      >
        <Text selectable style={styles.summaryText}>
          background/1 summary: {summaryOfBackground(background)}
        </Text>
      </View>
      <Text testID="background-check-retry-result" selectable style={styles.log}>
        {row("retry result", retry.result)}
      </Text>
      <Text testID="background-check-retry-settlements" selectable style={styles.log}>
        {row("retry settlements", retry.settlements)}
      </Text>
      <Text testID="background-check-retry-attempts" selectable style={styles.log}>
        {row("retry presentation attempts", retry.presentationAttempts)}
      </Text>
      <Text testID="background-check-retry-gate-free" selectable style={styles.log}>
        {row("retry gate free", retry.gateFree)}
      </Text>
      <Text testID="background-check-retry-source" selectable style={styles.log}>
        {row("retry source intact", retry.sourceIntact)}
      </Text>
      <View
        accessible
        testID="background-check-retry-summary"
        accessibilityLabel={`retry/1 summary: ${summaryOfRetry(retry)}`}
        style={styles.summary}
      >
        <Text selectable style={styles.summaryText}>
          retry/1 summary: {summaryOfRetry(retry)}
        </Text>
      </View>
      <Text testID="background-check-cleanup-absent" selectable style={styles.summary}>
        background cleanup sources absent: {String(!fixtureDirectoryExists())}
      </Text>
    </Screen>
  );
}

function fixtureDirectoryExists(): boolean {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}share-background-driver/`).exists;
}

const styles = StyleSheet.create({
  button: { ...theme.button, minHeight: 40, paddingVertical: 8, paddingHorizontal: 12 },
  summary: {
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: 8,
  },
  summaryText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 19,
  },
  verdict: {
    backgroundColor: colors.surface,
    padding: 8,
    borderRadius: 8,
  },
  verdictText: {
    color: colors.text,
    fontSize: 10,
    lineHeight: 14,
  },
  log: {
    color: colors.accent,
    backgroundColor: colors.background,
    fontSize: 12,
    lineHeight: 19,
    padding: 12,
    borderRadius: 8,
  },
});
