import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Text, View } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { PickerGrantKillDriver } from "./checks/PickerGrantKillDriver";
import { usePickerRunner } from "./usePickerRunner";

/** Owned fixtures survive process termination; navigating away cleans this driver's ledger. */
export function GrantKillScreen(): React.JSX.Element {
  const [driver] = useState(() => new PickerGrantKillDriver());
  const [status, setStatus] = useState("ap13 preparing");
  const [details, setDetails] = useState<Array<string>>([]);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const runner = usePickerRunner();
  const { run, pick, mounted, isRunning } = runner;

  const perform = (action: () => Promise<string>) =>
    run("AP-13", async () => {
      if (mounted.current) {
        setStatus("ap13 working");
      }

      try {
        const operation = action();
        pending.current = operation;
        const result = await operation;

        if (mounted.current) {
          setStatus(result);
          setDetails([...driver.details]);
        }

        return [result];
      } catch (error) {
        if (mounted.current) {
          setStatus(`ap13 failed: ${String(error)}`);
        }

        throw error;
      }
    });

  const prepare = useEffectEvent(() => {
    void perform(() => driver.prepare());
  });

  useEffect(() => {
    prepare();

    return () => {
      // Queue behind a pending picker/verification before deleting owned data.
      // Process termination does not run React cleanup, preserving the restart ledger.
      void pending.current
        .catch(() => undefined)
        .then(() => driver.cleanup())
        .catch((cause: unknown) => {
          console.warn("AP-13 unmount cleanup failed", cause);
        });
    };
  }, [driver]);

  const header = (
    <>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Start new run"
          testID="ap13-reset"
          disabled={isRunning}
          onPress={() => perform(() => driver.reset())}
        />
        <ActionButton
          title="Pick and persist twice"
          testID="ap13-persist"
          disabled={isRunning}
          onPress={() => perform(() => driver.persist(pick))}
        />
        <ActionButton
          title="Restore after kill"
          testID="ap13-verify"
          disabled={isRunning}
          onPress={() => perform(() => driver.verifyAfterKill())}
        />
        <ActionButton
          title="Clean up AP-13"
          testID="ap13-cleanup"
          disabled={isRunning}
          onPress={() => perform(() => driver.cleanup())}
        />
      </View>
      <Text testID="ap13-status" style={theme.note}>
        {status}
      </Text>
    </>
  );

  return (
    <Screen
      route="PickerGrantKill"
      title="AP-13 grants across a kill"
      meta={isRunning ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Select ap13-qa/ap13-report.txt (Android: Harness). It is persisted twice. Kill and relaunch
        the app, return here without starting a new run, restore both tokens, then clean up.
      </Text>
      {details.map((line, index) => (
        <Text key={`${index}-${line}`} selectable style={theme.note}>
          {line}
        </Text>
      ))}
    </Screen>
  );
}
