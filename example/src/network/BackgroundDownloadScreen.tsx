import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { messageOf } from "../driverSupport";
import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { ActionVerdict, idleAction } from "./ActionVerdict";
import type { ActionState } from "./ActionVerdict";
import {
  BackgroundDownloadChecks,
  backgroundDownloadFixture,
} from "./checks/BackgroundDownloadChecks";

export function BackgroundDownloadScreen(): React.JSX.Element {
  const [checks] = useState(() => new BackgroundDownloadChecks());
  const [ready, setReady] = useState("an1 preparing");
  const [baseline, setBaseline] = useState(idleAction);
  const [start, setStart] = useState(idleAction);
  const [afterKill, setAfterKill] = useState(idleAction);
  const [afterWait, setAfterWait] = useState(idleAction);
  const [cleanup, setCleanup] = useState(idleAction);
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
          setReady(`an1 failed: ${messageOf(cause)}`);
        }
      },
    );

    return () => {
      active = false;
      // A kill never runs this, so the ledger of a started run survives it.
      void prepared
        .catch(() => undefined)
        .then(() => checks.cleanupUnlessStarted())
        .catch((cause: unknown) => console.warn("AN-1 unmount cleanup failed", cause));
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

  const states = [baseline, start, afterKill, afterWait, cleanup];
  const busy = states.some((state) => state.status === "running");

  const header = (
    <>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Start new run"
          testID="an1-reset"
          disabled={busy}
          onPress={() => {
            void run(() => checks.reset(), setBaseline);
          }}
        />
        <ActionButton
          title="Start download"
          testID="an1-start"
          disabled={busy}
          onPress={() => {
            void run(() => checks.start(setBytes), setStart);
          }}
        />
        <ActionButton
          title="Attach after kill"
          testID="an1-attach"
          disabled={busy}
          onPress={() => {
            void run(() => checks.attachAfterKill(), setAfterKill);
          }}
        />
        <ActionButton
          title="Attach after wait"
          testID="an1-attach-waiting"
          disabled={busy}
          onPress={() => {
            void run(() => checks.attachAfterWait(setBytes), setAfterWait);
          }}
        />
        <ActionButton
          title="Clean up AN-1"
          testID="an1-cleanup"
          disabled={busy}
          onPress={() => {
            void run(() => checks.cleanup(), setCleanup);
          }}
        />
      </View>
      <Text testID="an1-ready" style={theme.note}>
        {ready}
      </Text>
      <ActionVerdict testID="an1-baseline" label="an1 baseline" state={baseline} />
      <ActionVerdict testID="an1-start-verdict" label="an1 start" state={start} />
      <ActionVerdict testID="an1-after-kill" label="an1 after kill" state={afterKill} />
      <ActionVerdict testID="an1-after-wait" label="an1 after wait" state={afterWait} />
      <ActionVerdict testID="an1-cleanup-verdict" label="an1 cleanup" state={cleanup} />
      <Text testID="an1-summary" style={theme.note}>
        an1 summary: {summary(states, [afterKill, afterWait])}
      </Text>
    </>
  );

  return (
    <Screen
      route="NetworkBackgroundDownload"
      title="AN-1 background download"
      meta={busy ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Start a new run, start the download ({backgroundDownloadFixture.size} bytes from the fixture
        server, about a minute), then end the process of the app while it runs. Relaunch, return
        here and attach: the system finished the download meanwhile. When Android left the job
        waiting after the kill instead, attach after wait: opening the app lets the job run.
      </Text>
      <Text testID="an1-progress" selectable style={theme.note}>
        an1 progress: {bytes} bytes
      </Text>
      {details.map((line) => (
        <Text key={line} selectable style={theme.note}>
          {line}
        </Text>
      ))}
    </Screen>
  );
}

function summary(states: Array<ActionState>, attaches: Array<ActionState>): string {
  if (states.some((state) => state.status === "failed")) {
    return "FAIL";
  }

  return attaches.some((state) => state.status === "passed") ? "PASS" : "pending";
}
