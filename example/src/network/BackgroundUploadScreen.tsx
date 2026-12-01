import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { messageOf } from "../driverSupport";
import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { BackgroundUploadChecks, backgroundUploadFixture } from "./checks/BackgroundUploadChecks";

/** State of one action. */
type ActionState =
  | { status: "idle" | "running" | "passed" }
  | { status: "failed"; message: string };

const idle: ActionState = { status: "idle" };

/** AN-2 QA driver: one verdict per action, plus a summary. A run in progress survives unmount and a kill. */
export function BackgroundUploadScreen(): React.JSX.Element {
  const [checks] = useState(() => new BackgroundUploadChecks());
  const [ready, setReady] = useState("an2 preparing");
  const [baseline, setBaseline] = useState(idle);
  const [start, setStart] = useState(idle);
  const [afterKill, setAfterKill] = useState(idle);
  const [cleanup, setCleanup] = useState(idle);
  const [bytes, setBytes] = useState(0);
  const [details, setDetails] = useState<Array<string>>([]);

  useEffect(() => {
    let active = true;
    const prepared = checks.prepare();

    prepared.then(
      (line) => {
        if (active) {
          setReady(line);
        }
      },
      (cause: unknown) => {
        if (active) {
          setReady(`an2 failed: ${messageOf(cause)}`);
        }
      },
    );

    return () => {
      active = false;
      // A kill never runs this, so the ledger of a started run survives it.
      void prepared
        .catch(() => undefined)
        .then(() => checks.cleanupUnlessStarted())
        .catch((cause: unknown) => console.warn("AN-2 unmount cleanup failed", cause));
    };
  }, [checks]);

  const run = async (work: () => Promise<string>, update: (state: ActionState) => void) => {
    update({ status: "running" });

    try {
      await work();
      update({ status: "passed" });
    } catch (cause) {
      update({ status: "failed", message: messageOf(cause) });
    }

    setDetails([...checks.details]);
  };

  const states = [baseline, start, afterKill, cleanup];
  const busy = states.some((state) => state.status === "running");

  const header = (
    <>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Start new run"
          testID="an2-reset"
          disabled={busy}
          onPress={() => {
            void run(() => checks.reset(), setBaseline);
          }}
        />
        <ActionButton
          title="Start upload"
          testID="an2-start"
          disabled={busy}
          onPress={() => {
            void run(() => checks.start(setBytes), setStart);
          }}
        />
        <ActionButton
          title="Attach after kill"
          testID="an2-attach"
          disabled={busy}
          onPress={() => {
            void run(() => checks.attachAfterKill(), setAfterKill);
          }}
        />
        <ActionButton
          title="Clean up AN-2"
          testID="an2-cleanup"
          disabled={busy}
          onPress={() => {
            void run(() => checks.cleanup(), setCleanup);
          }}
        />
      </View>
      <Text testID="an2-ready" style={theme.note}>
        {ready}
      </Text>
      <Verdict testID="an2-baseline" label="an2 baseline" state={baseline} />
      <Verdict testID="an2-start-verdict" label="an2 start" state={start} />
      <Verdict testID="an2-after-kill" label="an2 after kill" state={afterKill} />
      <Verdict testID="an2-cleanup-verdict" label="an2 cleanup" state={cleanup} />
      <Text testID="an2-summary" style={theme.note}>
        an2 summary: {summary(states, afterKill)}
      </Text>
    </>
  );

  return (
    <Screen
      route="NetworkBackgroundUpload"
      title="AN-2 background upload"
      meta={busy ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Start a new run, start the upload ({backgroundUploadFixture.size} bytes to the fixture
        server, about a minute), then end the process of the app while it runs. Relaunch, return
        here and attach: the system finished the upload meanwhile, and the attach resolves with the
        status of the reply.
      </Text>
      <Text testID="an2-progress" selectable style={theme.note}>
        an2 progress: {bytes} bytes
      </Text>
      {details.map((line) => (
        <Text key={line} selectable style={theme.note}>
          {line}
        </Text>
      ))}
    </Screen>
  );
}

/** FAIL if any action failed, PASS once the attach after the kill passed, else pending. */
function summary(states: Array<ActionState>, afterKill: ActionState): string {
  if (states.some((state) => state.status === "failed")) {
    return "FAIL";
  }

  return afterKill.status === "passed" ? "PASS" : "pending";
}

const words: Record<ActionState["status"], string> = {
  idle: "pending",
  running: "pending",
  passed: "ok",
  failed: "FAIL",
};

/** One verdict line, with its error below. */
function Verdict({
  testID,
  label,
  state,
}: {
  testID: string;
  label: string;
  state: ActionState;
}): React.JSX.Element {
  return (
    <>
      <Text testID={testID} style={theme.note}>
        {label}: {words[state.status]}
      </Text>
      {state.status === "failed" && (
        <Text selectable style={theme.error}>
          {state.message}
        </Text>
      )}
    </>
  );
}
