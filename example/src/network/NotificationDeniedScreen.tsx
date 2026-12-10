import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { messageOf } from "../driverSupport";
import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import {
  NotificationDeniedChecks,
  notificationDeniedFixture,
} from "./checks/NotificationDeniedChecks";

/** State of one action. */
type ActionState =
  | { status: "idle" | "running" | "passed" }
  | { status: "failed"; message: string };

const idle: ActionState = { status: "idle" };

/** AN-3 QA driver: one verdict per action, plus a summary. */
export function NotificationDeniedScreen(): React.JSX.Element {
  const [checks] = useState(() => new NotificationDeniedChecks());
  const [ready, setReady] = useState("an3 preparing");
  const [download, setDownload] = useState(idle);
  const [cleanup, setCleanup] = useState(idle);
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
          setReady(`an3 failed: ${messageOf(cause)}`);
        }
      },
    );

    return () => {
      active = false;
      void prepared
        .catch(() => undefined)
        .then(() => checks.cleanup())
        .catch((cause: unknown) => console.warn("AN-3 unmount cleanup failed", cause));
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

  const states = [download, cleanup];
  const busy = states.some((state) => state.status === "running");

  const header = (
    <>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="Run download"
          testID="an3-run"
          disabled={busy}
          onPress={() => {
            void run(() => checks.download(), setDownload);
          }}
        />
        <ActionButton
          title="Clean up AN-3"
          testID="an3-cleanup"
          disabled={busy}
          onPress={() => {
            void run(() => checks.cleanup(), setCleanup);
          }}
        />
      </View>
      <Text testID="an3-ready" style={theme.note}>
        {ready}
      </Text>
      <Verdict testID="an3-download-verdict" label="an3 download" state={download} />
      <Verdict testID="an3-cleanup-verdict" label="an3 cleanup" state={cleanup} />
      <Text testID="an3-summary" style={theme.note}>
        an3 summary: {summary(states, download)}
      </Text>
    </>
  );

  return (
    <Screen
      route="NetworkNotificationDenied"
      title="AN-3 notifications denied"
      meta={busy ? "working…" : "fixture owned"}
      header={header}
    >
      <Text style={theme.note}>
        Deny the notification permission before opening the app, then run the download (
        {notificationDeniedFixture.size} bytes from the fixture server). The app never asks for the
        permission: the transfer job must finish without it, and the permission must still be denied
        afterwards.
      </Text>
      {details.map((line) => (
        <Text key={line} selectable style={theme.note}>
          {line}
        </Text>
      ))}
    </Screen>
  );
}

/** FAIL if any action failed, PASS once the download passed, else pending. */
function summary(states: Array<ActionState>, download: ActionState): string {
  if (states.some((state) => state.status === "failed")) {
    return "FAIL";
  }

  return download.status === "passed" ? "PASS" : "pending";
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
