import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { messageOf } from "../driverSupport";
import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { ActionVerdict, idleAction } from "./ActionVerdict";
import type { ActionState } from "./ActionVerdict";
import { ResumeAfterKillChecks, resumeAfterKillFixture } from "./checks/ResumeAfterKillChecks";

export function ResumeAfterKillScreen(): React.JSX.Element {
  const [checks] = useState(() => new ResumeAfterKillChecks());
  const [ready, setReady] = useState("an4 preparing");
  const [baseline, setBaseline] = useState(idleAction);
  const [start, setStart] = useState(idleAction);
  const [afterKill, setAfterKill] = useState(idleAction);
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
          setReady(`an4 failed: ${messageOf(cause)}`);
        }
      },
    );

    return () => {
      active = false;
      // A kill never runs this, so the ledger of a started run survives it.
      void prepared
        .catch(() => undefined)
        .then(() => checks.cleanupUnlessStarted())
        .catch((cause: unknown) => console.warn("AN-4 unmount cleanup failed", cause));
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
          testID="an4-reset"
          disabled={busy}
          onPress={() => {
            void run(() => checks.reset(), setBaseline);
          }}
        />
        <ActionButton
          title="Start download"
          testID="an4-start"
          disabled={busy}
          onPress={() => {
            void run(() => checks.start(setBytes), setStart);
          }}
        />
        <ActionButton
          title="Resume after kill"
          testID="an4-resume"
          disabled={busy}
          onPress={() => {
            void run(() => checks.resumeAfterKill(setBytes), setAfterKill);
          }}
        />
        <ActionButton
          title="Clean up AN-4"
          testID="an4-cleanup"
          disabled={busy}
          onPress={() => {
            void run(() => checks.cleanup(), setCleanup);
          }}
        />
      </View>
      <Text testID="an4-ready" style={theme.note}>
        {ready}
      </Text>
      <ActionVerdict testID="an4-baseline" label="an4 baseline" state={baseline} />
      <ActionVerdict testID="an4-start-verdict" label="an4 start" state={start} />
      <ActionVerdict testID="an4-after-kill" label="an4 after kill" state={afterKill} />
      <ActionVerdict testID="an4-cleanup-verdict" label="an4 cleanup" state={cleanup} />
      <Text testID="an4-summary" style={theme.note}>
        an4 summary: {summary(states, afterKill)}
      </Text>
    </>
  );

  return (
    <Screen
      route="NetworkResumeAfterKill"
      title="AN-4 resume after a kill"
      meta={busy ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Start a new run, start the download ({resumeAfterKillFixture.size} bytes from the fixture
        server, about 25 seconds), then end the process of the app while it runs. Relaunch, return
        here and resume: the stored resume data continues from the bytes that had arrived.
      </Text>
      <Text testID="an4-progress" selectable style={theme.note}>
        an4 progress: {bytes} bytes
      </Text>
      {details.map((line) => (
        <Text key={line} selectable style={theme.note}>
          {line}
        </Text>
      ))}
    </Screen>
  );
}

function summary(states: Array<ActionState>, afterKill: ActionState): string {
  if (states.some((state) => state.status === "failed")) {
    return "FAIL";
  }

  return afterKill.status === "passed" ? "PASS" : "pending";
}
