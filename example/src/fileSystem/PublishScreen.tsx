import React, { useEffect, useState } from "react";
import { Text } from "react-native";

import { ActionButton } from "../navigation/ActionButton";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";
import { PublishChecks, publishFixture } from "./checks/PublishChecks";
import type { PublishVerdict } from "./checks/PublishChecks";

/** State of one action. */
type ActionState<T> =
  | { status: "idle" | "running" }
  | { status: "passed"; value: T }
  | { status: "failed"; message: string };

type ActionStatus = ActionState<void>["status"];

const verdictWords: Record<ActionStatus, string> = {
  idle: "pending",
  running: "pending",
  passed: "PASS",
  failed: "FAIL",
};

/** The Android flow waits for "Baseline: ready". */
const baselineWords: Record<ActionStatus, string> = {
  idle: "preparing",
  running: "preparing",
  passed: "ready",
  failed: "FAIL",
};

/** Publish QA driver: one verdict per action, plus a summary. Unmount removes the fixture. */
export function PublishScreen(): React.JSX.Element {
  const [checks] = useState(() => new PublishChecks());
  const [prepare, setPrepare] = useState<ActionState<void>>({ status: "idle" });
  const [publish, setPublish] = useState<ActionState<PublishVerdict>>({ status: "idle" });
  const [cleanup, setCleanup] = useState<ActionState<void>>({ status: "idle" });

  useEffect(() => {
    let active = true;
    const prepared = checks.prepare();

    void run(
      () => prepared,
      (state) => {
        if (active) {
          setPrepare(state);
        }
      },
    );

    return () => {
      active = false;
      // Wait for prepare, then clean up even if it failed.
      void prepared
        .catch((cause: unknown) => console.error("Publish fixture prepare failed", cause))
        .then(() => checks.cleanup())
        .catch((cause: unknown) => console.error("Publish fixture cleanup failed", cause));
    };
  }, [checks]);

  const outcome = publish.status === "passed" ? publish.value : undefined;

  return (
    <Screen route="Publish" title="Publish in the file browser">
      <Text style={theme.note}>
        Publish {publishFixture.name}, then inspect Downloads on Android or the app folder under On
        My iPhone in Files.
      </Text>
      <Verdict testID="publish-baseline" label="Baseline" state={prepare} words={baselineWords} />
      <ActionButton
        title="Publish fixture"
        testID="publish-copy"
        disabled={prepare.status !== "passed" || publish.status !== "idle"}
        onPress={() => {
          void run(() => checks.publish(), setPublish);
        }}
      />
      <Verdict testID="publish-action-verdict" label="Publish" state={publish} />
      {outcome?.status === "published" && (
        <Text testID="publish-name" style={theme.path}>
          {outcome.name}
        </Text>
      )}
      {outcome?.status === "refused" && (
        <Text testID="publish-rejection" style={theme.note}>
          {outcome.code}
        </Text>
      )}
      <ActionButton
        title="Remove fixture"
        testID="publish-cleanup"
        disabled={publish.status !== "passed" || cleanup.status !== "idle"}
        onPress={() => {
          void run(() => checks.cleanup(), setCleanup);
        }}
      />
      <Verdict testID="publish-cleanup-verdict" label="Cleanup" state={cleanup} />
      <Text testID="publish-summary" style={theme.note}>
        Summary: {summaryAll([prepare.status, publish.status, cleanup.status])}
      </Text>
    </Screen>
  );
}

/** Runs one action and records its result. */
async function run<T>(
  work: () => Promise<T>,
  update: (state: ActionState<T>) => void,
): Promise<void> {
  update({ status: "running" });

  try {
    update({ status: "passed", value: await work() });
  } catch (error) {
    update({ status: "failed", message: error instanceof Error ? error.message : String(error) });
  }
}

/** FAIL if any action failed, PASS if all passed, else pending. */
function summaryAll(statuses: Array<ActionStatus>): string {
  if (statuses.includes("failed")) {
    return "FAIL";
  }

  return statuses.every((status) => status === "passed") ? "PASS" : "pending";
}

/** One verdict line, with its error below. */
function Verdict<T>({
  testID,
  label,
  state,
  words = verdictWords,
}: {
  testID: string;
  label: string;
  state: ActionState<T>;
  words?: Record<ActionStatus, string>;
}): React.JSX.Element {
  return (
    <>
      <Text testID={testID} style={theme.note}>
        {label}: {words[state.status]}
      </Text>
      {state.status === "failed" && <Text style={theme.error}>{state.message}</Text>}
    </>
  );
}
