import { Picker } from "react-native-nitro-file-manager";

import { wait } from "../../driverSupport";

/** The competing pick, made while the first chooser should still be up. */
async function attemptCompetingPick(): Promise<string> {
  const attemptedAt = new Date().toISOString();
  const controller = new AbortController();
  // If a regression admits the second chooser, bound its lifetime and report failure.
  const deadline = setTimeout(() => controller.abort(), 3000);

  try {
    await Picker.pickFile({ signal: controller.signal });

    return "FAIL: competing picker resolved instead of rejecting invalidArgument.";
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "invalidArgument"
      ? `Second pick -> invalidArgument; first request was still pending. Attempted at ${attemptedAt}`
      : `FAIL: competing picker returned ${String(error)}`;
  } finally {
    clearTimeout(deadline);
  }
}

/** Keep the first chooser visible until the timed competing request has been attempted. */
export async function checkCompetingPick(signal: AbortSignal): Promise<Array<string>> {
  let firstSettled = false;

  const first = Picker.pickFile({ signal }).finally(() => {
    firstSettled = true;
  });

  const second = wait(8000).then(() =>
    firstSettled
      ? "INCONCLUSIVE: first pick settled before the competing request."
      : attemptCompetingPick(),
  );

  // Attach both handlers immediately; no orphaned rejection while the chooser is visible.
  const [file, result] = await Promise.all([first, second]);

  if (!result.startsWith("Second pick")) {
    throw new Error(result);
  }

  if (file !== undefined) {
    throw new Error(
      `Dismiss the first chooser without selecting a file. Selected URI: ${file.uri}`,
    );
  }

  return [
    result,
    "First chooser dismissed -> undefined. Now open and dismiss a fresh pick to verify recovery.",
  ];
}
