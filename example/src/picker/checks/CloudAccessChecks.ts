import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { object, pipe, regex, safeParse, string } from "valibot";
import type { InferOutput } from "valibot";

const text = "iCloud access fixture\n";

const SessionSchema = object(
  {
    uri: string("Invalid ledger fields."),
    token: pipe(
      string("Invalid ledger fields."),
      regex(/^nfm-picker:2:ios:[0-9a-f-]{36}$/, "Invalid token format."),
    ),
    name: pipe(
      string("Invalid ledger fields."),
      regex(/^nfm-cloud-[0-9]+\.txt$/, "Invalid owned fixture name."),
    ),
  },
  "Invalid ledger.",
);

type Session = InferOutput<typeof SessionSchema>;

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`iCloud check: ${message}`);
  }
}

function ledger() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}icloud-access-check.json`);
}

function savedToken() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}picker-token.txt`);
}

function canonical(uri: string): string {
  return uri.replace("file:///private/var/", "file:///var/");
}

async function readSession(): Promise<Session> {
  const info = ledger().info();
  check(
    info.exists && info.size !== undefined && info.size <= 4096,
    "Save the iCloud test token first.",
  );
  const value: unknown = JSON.parse(await ledger().text());
  const result = safeParse(SessionSchema, value);

  if (!result.success) {
    throw new Error(`iCloud check: ${result.issues[0].message}`);
  }

  return result.output;
}

async function notFound(token: string): Promise<void> {
  try {
    await Picker.restore(token);
  } catch (error) {
    check(
      error instanceof Error && "code" in error && error.code === "notFound",
      `Expected notFound; received ${String(error)}`,
    );

    return;
  }

  throw new Error("iCloud check: forgotten token unexpectedly restored.");
}

export const cloudChecks = {
  async prepare(directory: Directory | undefined): Promise<Array<string>> {
    check(directory !== undefined, "Pick the disposable iCloud folder first.");
    check(directory.basename === "NFM-iCloud-20260914", "Pick NFM-iCloud-20260914 only.");
    check(
      !canonical(directory.uri).startsWith(canonical(FileSystem.documentDirectory)),
      "The folder is still inside the app sandbox.",
    );
    check(
      !ledger().info().exists,
      "An iCloud check ledger already exists; finish that session first.",
    );
    const token = await savedToken().text();
    const restored = await Picker.restore(token);
    check(
      restored.isDirectory && canonical(restored.uri) === canonical(directory.uri),
      "Persist the picked iCloud directory first.",
    );
    const name = `nfm-cloud-${Date.now()}.txt`;
    const state: Session = { uri: directory.uri, token, name };
    // Record the exact token and unique owned filename for cleanup after a restart.
    await ledger().writeText(JSON.stringify(state));
    const file = directory.createFile(name);
    await file.writeText(text);
    check((await file.text()) === text, "Initial external write/read failed.");

    return [
      "iCloud fixture written and read. Exact token saved; restart the app, then Restore last token.",
      directory.uri,
      token,
      name,
    ];
  },

  async heldAccess(
    directory: Directory | undefined,
    onProgress: (lines: Array<string>) => void,
  ): Promise<Array<string>> {
    const state = await readSession();
    check(
      directory !== undefined && canonical(directory.uri) === canonical(state.uri),
      "Restore last token into the example first.",
    );
    const listed = (await directory.list()).find((entry) => entry.basename === state.name);
    check(
      listed !== undefined && !listed.isDirectory,
      "Restored directory did not list the test file.",
    );
    check((await listed.text()) === text, "Post-restart fixture bytes changed or access was lost.");
    const byUri = FileSystem.createFile(listed.uri);
    const handle = listed.open("readWrite");

    const lines = [
      state.uri,
      state.token,
      "Post-restart listed child read the original fixture bytes.",
    ];

    try {
      await Picker.forget(state.token);
      await notFound(state.token);

      if (savedToken().info().exists && (await savedToken().text()) === state.token) {
        await savedToken().remove();
      }

      lines.push("Token forgotten; fresh restore -> notFound.");
      onProgress([...lines]);
      check(
        (await directory.list()).some((entry) => entry.basename === state.name),
        "Held directory lost access after forget.",
      );
      check(
        (await listed.text()) === text && (await byUri.text()) === text,
        "Held child or URI-created file lost access.",
      );
      check(
        String.fromCharCode(...new Uint8Array(handle.readBytes(text.length))) === text,
        "Held handle lost read access.",
      );
      await listed.writeText("after forget\n", { append: true });
      check(
        (await byUri.text()) === `${text}after forget\n`,
        "Post-forget write did not reach the original.",
      );
      handle.seek(0);
      handle.writeBytes(new Uint8Array([73]).buffer);
      check(
        (await byUri.text()) === `I${text.slice(1)}after forget\n`,
        "Post-forget handle write failed.",
      );
      const child = directory.createFile(`nfm-after-forget-${Date.now()}.txt`);

      try {
        await child.writeText("created after forget\n");
        check((await child.text()) === "created after forget\n", "New child round trip failed.");
      } finally {
        await child.remove({ idempotent: true });
      }

      lines.push(
        "PASS: external directory, listed child, URI-created file and read/write handle stayed usable after forget; new child round trip succeeded.",
      );
    } finally {
      handle.close();
      await listed.remove({ idempotent: true });
    }

    lines.push(
      "Handle closed; test children removed. Restart, then Verify forgotten iCloud token.",
    );

    return lines;
  },

  async verifyForgotten(): Promise<Array<string>> {
    const state = await readSession();
    await notFound(state.token);
    await Picker.forget(state.token);
    await ledger().remove();

    return [
      "PASS: exact forgotten iCloud token -> notFound after restart. Replay ledger removed.",
      state.token,
      "Remove the empty NFM-iCloud-20260914 folder in Files.",
    ];
  },
};
