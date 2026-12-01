import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { foreignGrantChecks, foreignGrantFixture } from "./checks/SharingForeignGrantChecks";

type ButtonId =
  | "foreign-grant-reset"
  | "foreign-grant-share"
  | "foreign-grant-confirm-restart"
  | "foreign-grant-finalize"
  | "foreign-grant-cleanup";

const buttons: Array<[ButtonId, string]> = [
  ["foreign-grant-reset", "Start new run · SH12"],
  ["foreign-grant-share", "Share to foreign recipient"],
  ["foreign-grant-confirm-restart", "Confirm host restart"],
  ["foreign-grant-finalize", "Finalize recipient read"],
  ["foreign-grant-cleanup", "Clean up owned artifacts"],
];

export function SharingForeignGrantChecksScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [fixture, setFixture] = useState<Array<string>>(["foreign fixture: preparing"]);
  const [error, setError] = useState<string | undefined>();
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
    const unsubscribe = foreignGrantChecks.subscribe(() => onRefresh());
    void foreignGrantChecks.prepare().then(
      (lines) => {
        if (mounted.current) {
          setFixture(lines);
        }

        if (mounted.current) {
          setRunning(false);
        }

        if (mounted.current) {
          setError(undefined);
        }

        onRefresh();
      },
      (cause: unknown) => {
        if (mounted.current) {
          setFixture([`foreign error: ${String(cause)}`]);
        }

        if (mounted.current) {
          setRunning(false);
        }

        if (mounted.current) {
          setError(String(cause));
        }

        onRefresh();
      },
    );

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, []);

  const run = (action: () => Promise<void>) => {
    if (running) {
      return;
    }

    setRunning(true);
    setError(undefined);

    void action()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (mounted.current) {
          setRunning(false);
        }

        refresh();
      });
  };

  const record = foreignGrantChecks.getRecord();

  const disabled = (id: ButtonId): boolean => {
    if (running) {
      return true;
    }

    if (id === "foreign-grant-reset") {
      return false;
    }

    if (id === "foreign-grant-share") {
      return record.phase !== "idle";
    }

    if (id === "foreign-grant-confirm-restart") {
      return record.phase !== "handed-off";
    }

    if (id === "foreign-grant-finalize") {
      return record.phase !== "restarted";
    }

    return !foreignGrantChecks.canCleanup();
  };

  const action: Record<ButtonId, () => Promise<void>> = {
    "foreign-grant-reset": () => foreignGrantChecks.reset(),
    "foreign-grant-share": () => foreignGrantChecks.shareToForeignRecipient(),
    "foreign-grant-confirm-restart": () => foreignGrantChecks.confirmHostRestart(),
    "foreign-grant-finalize": () => foreignGrantChecks.finalize(),
    "foreign-grant-cleanup": () => foreignGrantChecks.cleanup(),
  };

  const verdict =
    `foreign sender verdict: phase=${record.phase}; result=${record.result}; ` +
    `host-replaced=${String(record.hostAfter?.id !== undefined && record.hostAfter.id !== record.hostBefore.id)}; ` +
    `activity=${record.activity}; batch=${record.batchAfterRestart}; source=${String(record.sourceIntact)}; cleanup=${record.cleanupBatches}`;

  return (
    <Screen
      route="SharingForeignGrantChecks"
      title="SH12 · Foreign grant after host restart"
      meta={running ? "working…" : record.phase === "idle" ? "fixture owned" : record.phase}
      header={
        <>
          <View style={theme.buttonGrid}>
            {buttons.map(([id, label]) => {
              const isDisabled = disabled(id);

              return (
                <Pressable
                  key={id}
                  testID={id}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isDisabled }}
                  disabled={isDisabled}
                  onPress={() => run(action[id])}
                  style={({ pressed }) => [
                    styles.button,
                    isDisabled && theme.buttonDisabled,
                    pressed && theme.buttonPressed,
                  ]}
                >
                  <Text style={theme.buttonText}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text testID="foreign-grant-latest" selectable style={styles.summary}>
            {foreignGrantChecks.latestLine()}
          </Text>
          <Text testID="foreign-grant-summary" selectable style={styles.summary}>
            foreign summary: {foreignGrantChecks.summary()}
          </Text>
          <View
            accessible
            testID="foreign-grant-verdict"
            accessibilityLabel={verdict}
            style={styles.verdict}
          >
            <Text selectable style={styles.verdictText}>
              {verdict}
            </Text>
          </View>
          {error !== undefined && (
            <Text testID="foreign-grant-error" selectable style={styles.error}>
              {error}
            </Text>
          )}
        </>
      }
    >
      <Text style={theme.note}>
        Share the owned fixture through the real Android chooser to Nitro Foreign Share Receiver.
        Keep the recipient open with zero reads and a read-only grant. Press Home and let the
        recorded process-death step verify the saved handoff and kill the sender. Restore the
        recipient, read the file, then finish the recipient before returning here to confirm the new
        host process and clean up the owned batch and fixture.
      </Text>
      {fixture.map((line, index) => (
        <Text key={line} testID={`foreign-grant-fixture-${index}`} selectable style={styles.log}>
          {line}
        </Text>
      ))}
      <Text testID="foreign-grant-phase" selectable style={styles.log}>
        foreign phase: {record.phase}
      </Text>
      <Text testID="foreign-grant-result" selectable style={styles.log}>
        foreign result: {record.result}
      </Text>
      <Text testID="foreign-grant-host-before" selectable style={styles.log}>
        host process before: {record.hostBefore.id || "none"} pid={record.hostBefore.pid}
      </Text>
      <Text testID="foreign-grant-host-after" selectable style={styles.log}>
        host process after: {record.hostAfter?.id ?? "none"} pid={record.hostAfter?.pid ?? 0}
      </Text>
      <Text testID="foreign-grant-receiver-package" selectable style={styles.log}>
        receiver package: {foreignGrantFixture.receiverPackage}
      </Text>
      <Text testID="foreign-grant-result-activity" selectable style={styles.log}>
        chooser activity: {record.activity}
      </Text>
      <Text testID="foreign-grant-batch-id" selectable style={styles.log}>
        batch id: {record.batchId}
      </Text>
      <Text testID="foreign-grant-batch" selectable style={styles.log}>
        batch after restart: {record.batchAfterRestart}
      </Text>
      <Text testID="foreign-grant-provider-uri" selectable style={styles.log}>
        provider uri: {record.providerUri}
      </Text>
      <Text testID="foreign-grant-expected-size" selectable style={styles.log}>
        expected bytes: {record.expectedSize}
      </Text>
      <Text testID="foreign-grant-expected-hash" selectable style={styles.log}>
        expected sha256: {record.expectedSha256}
      </Text>
      <Text testID="foreign-grant-source" selectable style={styles.log}>
        source intact: {String(record.sourceIntact)}
      </Text>
      <Text testID="foreign-grant-cleanup" selectable style={styles.log}>
        cleanup batches: {record.cleanupBatches}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  button: { flexGrow: 1, minWidth: "44%", margin: 4 },
  summary: { marginTop: 4, fontWeight: "600" },
  verdict: { marginTop: 4 },
  verdictText: { fontWeight: "600" },
  error: { marginTop: 4, color: "#b42318" },
  log: { marginTop: 8 },
});
