import { FileSystem, Picker } from "react-native-nitro-file-manager";
import {
  check as checkValue,
  exactOptional,
  object,
  pipe,
  regex,
  safeParse,
  string,
} from "valibot";
import type { InferOutput } from "valibot";

type Session = InferOutput<ReturnType<typeof sessionSchema>>;

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Token check: ${message}`);
  }
}

function ledger() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}ap11-token-check.json`);
}

function tokenFile() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}picker-token.txt`);
}

function sessionSchema() {
  const prefix = FileSystem.documentDirectory;

  return object(
    {
      uri: pipe(
        string("Invalid fixture URI."),
        checkValue(
          (uri) =>
            uri.startsWith(prefix) && /^ap11-[0-9]+-[a-z0-9]+\/$/.test(uri.slice(prefix.length)),
          "Fixture URI is not an AP-11 directory.",
        ),
      ),
      token: exactOptional(
        pipe(
          string("Invalid saved replay token."),
          regex(/^nfm-picker:2:ios:[0-9a-f-]{36}$/, "Invalid saved replay token."),
        ),
      ),
    },
    "Invalid AP-11 ledger.",
  );
}

async function session(): Promise<Session> {
  const file = ledger();
  const info = file.info();
  check(info.exists && info.size !== undefined && info.size <= 4096, "Prepare AP-11 folder first.");
  const value: unknown = JSON.parse(await file.text());
  const result = safeParse(sessionSchema(), value);

  if (!result.success) {
    throw new Error(`Token check: ${result.issues[0].message}`);
  }

  return result.output;
}

async function expectCode<T>(action: () => Promise<T>, expected: string): Promise<void> {
  try {
    await action();
  } catch (error) {
    check(
      error instanceof Error && "code" in error && error.code === expected,
      `Expected ${expected}; received ${String(error)}`,
    );

    return;
  }

  throw new Error(`Token check: expected ${expected}, but the call resolved.`);
}

export const tokenChecks = {
  async prepare(): Promise<Array<string>> {
    check(!ledger().info().exists, "Clean up the previous AP-11 session first.");
    check(!tokenFile().info().exists, "Forget the existing saved registration before AP-11.");
    const uri = `${FileSystem.documentDirectory}ap11-${Date.now()}-${Math.random().toString(36).slice(2)}/`;
    const root = FileSystem.createDirectory(uri);
    root.create();

    try {
      await ledger().writeText(JSON.stringify({ uri }));
    } catch (error) {
      try {
        await root.remove();
      } catch (cleanupError) {
        throw new Error(
          `${String(error)}; fixture cleanup failed at ${uri}: ${String(cleanupError)}`,
          { cause: cleanupError },
        );
      }

      throw error;
    }

    root.createDirectory("sub");
    await root.createFile("a.txt").writeText("a\n");
    await root.createFile("b.txt").writeText("b\n");

    return [
      "AP-11 sandbox folder ready. Pick this folder, persist it, then save the replay token.",
      uri,
    ];
  },

  async saveReplay(): Promise<Array<string>> {
    const state = await session();
    check(state.token === undefined, "A replay token is already saved; do not replace it.");
    const token = await tokenFile().text();
    check(/^nfm-picker:2:ios:[0-9a-f-]{36}$/.test(token), "Unexpected issued token format.");
    const restored = await Picker.restore(token);
    check(restored.isDirectory, "Persist the AP-11 directory, not a file.");
    // Files may return /private/var while the factory uses /var on iOS.
    check(
      restored.uri.replace("file:///private/var/", "file:///var/") === state.uri,
      "The saved registration belongs to a different folder.",
    );
    await ledger().writeText(JSON.stringify({ ...state, token }));

    return [
      "Exact AP-11 replay token saved durably. Restart the app, then Restore last token.",
      token,
      restored.uri,
    ];
  },

  async verifyForgotten(): Promise<Array<string>> {
    const state = await session();
    check(state.token !== undefined, "Save the issued replay token before forgetting.");
    check(!tokenFile().info().exists, "Use Forget last token first.");
    const token = state.token;
    await expectCode(() => Picker.restore(token), "notFound");

    return ["AP-11 forgotten-token replay: notFound (exact previously issued token).", token];
  },

  async invalidTokens(onProgress: (lines: Array<string>) => void): Promise<Array<string>> {
    const uuid = "00000000-0000-4000-8000-000000000000";

    const cases = [
      { label: "Unknown iOS ID", token: `nfm-picker:2:ios:${uuid}`, code: "notFound" },
      {
        label: "Foreign Android token",
        token: `nfm-picker:2:android:${uuid}`,
        code: "invalidArgument",
      },
      { label: "Version 1 token", token: `nfm-picker:1:ios:${uuid}`, code: "invalidArgument" },
      {
        label: "Uppercase UUID",
        token: "nfm-picker:2:ios:AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
        code: "invalidArgument",
      },
      { label: "Garbage token", token: "garbage", code: "invalidArgument" },
    ];

    const lines: Array<string> = [];

    for (const entry of cases) {
      await expectCode(() => Picker.restore(entry.token), entry.code);
      lines.push(`${entry.label}: restore -> ${entry.code}`);
      onProgress([...lines]);

      if (entry.code === "notFound") {
        await Picker.forget(entry.token);
        lines.push(`${entry.label}: forget -> resolved`);
      } else {
        await expectCode(() => Picker.forget(entry.token), "invalidArgument");
        lines.push(`${entry.label}: forget -> invalidArgument`);
      }

      onProgress([...lines]);
    }

    return [
      "AP-12 PASS: all 10 restore/forget outcomes matched. Native registry unchanged was not instrumented.",
      ...lines,
    ];
  },

  async cleanup(): Promise<Array<string>> {
    const state = await session();

    if (state.token !== undefined) {
      await Picker.forget(state.token);
      const saved = tokenFile();

      if (saved.info().exists && (await saved.text()) === state.token) {
        await saved.remove();
      }
    }

    await FileSystem.createDirectory(state.uri).remove({ idempotent: true });
    await ledger().remove();

    return ["AP-11 registration forgotten; fixture folder and replay ledger removed."];
  },
};
