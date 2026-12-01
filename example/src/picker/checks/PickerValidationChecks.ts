import { FileSystem, Picker, Sharing } from "react-native-nitro-file-manager";

async function expectCode<T>(action: () => Promise<T>, expected: string): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === expected) {
      return;
    }

    throw new Error(`Expected ${expected}; received ${String(error)}`, { cause: error });
  }

  throw new Error(`Expected ${expected}, but the call resolved.`);
}

export async function checkPreAborted(): Promise<Array<string>> {
  const controller = new AbortController();
  controller.abort();
  const options = { signal: controller.signal };
  const lines: Array<string> = [];
  await expectCode(() => Picker.pickFile(options), "cancelled");
  lines.push("pickFile -> cancelled");
  await expectCode(() => Picker.pickFiles(options), "cancelled");
  lines.push("pickFiles -> cancelled");
  await expectCode(() => Picker.pickDirectory(options), "cancelled");
  lines.push("pickDirectory -> cancelled");
  const file = FileSystem.createFile(`${FileSystem.cacheDirectory}ap17-${Date.now()}.txt`);
  file.create();

  try {
    await file.writeText("AP-17 disposable share source\n");
    await expectCode(() => Sharing.share([file], options), "cancelled");
    lines.push("Sharing.share -> cancelled");
  } finally {
    await file.remove({ idempotent: true });
  }

  return [
    "AP-17 PASS: all four pre-aborted calls rejected cancelled. Check the screen for unexpected presentation.",
    ...lines,
  ];
}

export async function checkMalformedFilters(): Promise<Array<string>> {
  const lines: Array<string> = [];

  for (const types of [["image"], ["image/"], ["*/png"], ["image/png", "image"]]) {
    await expectCode(() => Picker.pickFile({ types }), "invalidArgument");
    lines.push(`${JSON.stringify(types)} -> invalidArgument`);
  }

  return [
    "AP-18 PASS: all four malformed-filter calls rejected invalidArgument. Check the screen for unexpected presentation.",
    ...lines,
  ];
}
