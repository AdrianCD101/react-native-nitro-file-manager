import React from "react";
import { Text } from "react-native";

import { theme } from "../theme";

export type ActionState =
  | { status: "idle" | "running" | "passed" }
  | { status: "failed"; message: string };

export const idleAction: ActionState = { status: "idle" };

const words: Record<ActionState["status"], string> = {
  idle: "pending",
  running: "pending",
  passed: "ok",
  failed: "FAIL",
};

export function ActionVerdict({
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
