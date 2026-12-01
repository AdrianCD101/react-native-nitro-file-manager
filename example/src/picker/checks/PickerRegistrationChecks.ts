import { FileSystem, Picker } from "react-native-nitro-file-manager";
import {
  array,
  check as checkValue,
  maxLength,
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
    throw new Error(`AP-13/14: ${message}`);
  }
}

function ledger() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}ap13-registration-check.json`);
}

async function save(state: Session): Promise<void> {
  await ledger().writeText(JSON.stringify(state));
}

function sessionSchema() {
  const prefix = FileSystem.documentDirectory;

  return object(
    {
      uri: pipe(
        string("Invalid fixture URI."),
        checkValue((uri) => uri.startsWith(prefix), "Invalid fixture URI."),
        checkValue(
          (uri) => /^ap13-[0-9]+-[a-z0-9]+\/$/.test(uri.slice(prefix.length)),
          "Fixture is not an AP-13 directory.",
        ),
      ),
      tokens: pipe(
        array(
          pipe(
            string("Invalid token."),
            regex(/^nfm-picker:2:ios:[0-9a-f-]{36}$/, "Invalid token."),
          ),
          "Invalid tokens.",
        ),
        maxLength(2, "Invalid tokens."),
      ),
    },
    "Invalid ledger.",
  );
}

async function load(): Promise<Session> {
  const info = ledger().info();
  check(
    info.exists && info.size !== undefined && info.size <= 4096,
    "Prepare AP-13 registrations first.",
  );
  const value: unknown = JSON.parse(await ledger().text());
  const result = safeParse(sessionSchema(), value);

  if (!result.success) {
    throw new Error(`AP-13/14: ${result.issues[0].message}`);
  }

  return result.output;
}

async function missing(token: string): Promise<void> {
  try {
    await Picker.restore(token);
  } catch (error) {
    check(
      error instanceof Error && "code" in error && error.code === "notFound",
      `Expected notFound; received ${String(error)}`,
    );

    return;
  }

  throw new Error("AP-13/14: restore unexpectedly succeeded; expected notFound.");
}

async function seed(uri: string): Promise<void> {
  const root = FileSystem.createDirectory(uri);
  root.create();
  await root.createFile("a.txt").writeText("AP-13 original\n");
}

async function usable(token: string, uri: string): Promise<void> {
  const restored = await Picker.restore(token);
  check(restored.isDirectory && restored.uri === uri, "Restored the wrong folder.");
  const children = await restored.list();
  check(
    children.length === 1 && children[0]?.basename === "a.txt",
    "Unexpected restored children.",
  );
  check(
    (await FileSystem.createFile(`${restored.uri}a.txt`).text()) === "AP-13 original\n",
    "Restored bytes changed.",
  );
  const child = restored.createFile("round-trip.txt");

  try {
    await child.writeText("AP-13 write check\n");
    check((await child.text()) === "AP-13 write check\n", "Restored write/read failed.");
  } finally {
    await child.remove({ idempotent: true });
  }
}

export const registrationChecks = {
  async prepare(onProgress: (lines: Array<string>) => void): Promise<Array<string>> {
    check(!ledger().info().exists, "Clean up AP-13/14 before preparing again.");

    const state: Session = {
      uri: `${FileSystem.documentDirectory}ap13-${Date.now()}-${Math.random().toString(36).slice(2)}/`,
      tokens: [],
    };

    // Journal the owned path before creating fixtures so interrupted setup can be cleaned.
    await save(state);
    await seed(state.uri);

    for (let index = 0; index < 2; index++) {
      const token = await Picker.persist(FileSystem.createDirectory(state.uri));
      state.tokens.push(token);
      onProgress([state.uri, ...state.tokens]);

      try {
        await save(state);
      } catch (error) {
        await Picker.forget(token);
        throw error;
      }
    }

    const [a, b] = state.tokens;
    check(a !== undefined && b !== undefined && a !== b, "Expected two distinct registrations.");
    await usable(a, state.uri);
    await usable(b, state.uri);
    await Picker.forget(a);
    await missing(a);
    await usable(b, state.uri);

    return [
      "AP-13 prepared: A and B were both usable; forgot A, A -> notFound, B still usable.",
      `A: ${a}`,
      `B: ${b}`,
      state.uri,
      "Restart the app, then Verify AP-13 registrations.",
    ];
  },

  async verify(): Promise<Array<string>> {
    const state = await load();
    const [a, b] = state.tokens;
    check(a !== undefined && b !== undefined, "Preparation did not finish; clean up and retry.");
    await missing(a);
    await usable(b, state.uri);
    await Picker.forget(a);
    await Picker.forget(a);

    return [
      "AP-13 PASS (sandbox): A -> notFound; B restored, listed and completed write/read/remove. Repeated forget(A) resolved.",
      `A: ${a}`,
      `B: ${b}`,
      state.uri,
      "Restart evidence is recorded by the tester. B remains registered for AP-14.",
    ];
  },

  async sourceRecovery(onProgress: (lines: Array<string>) => void): Promise<Array<string>> {
    const state = await load();
    const b = state.tokens[1];
    check(b !== undefined, "Prepare and verify AP-13 first.");
    await usable(b, state.uri);
    await FileSystem.createDirectory(state.uri).remove();
    await missing(b);
    const lines = ["AP-14: deleted sandbox source; restore(B) -> notFound.", `B: ${b}`, state.uri];
    onProgress([...lines]);
    await seed(state.uri);
    // Same sandbox path has a defined recovery contract; external bookmark identity differs.
    await usable(b, state.uri);
    lines.push(
      "AP-14 PASS (sandbox recovery): recreated the same path; the same B token restored and completed write/read/remove.",
    );

    return lines;
  },

  async cleanup(): Promise<Array<string>> {
    const state = await load();

    for (const token of state.tokens) {
      await Picker.forget(token);
      await Picker.forget(token);
      await missing(token);
    }

    await FileSystem.createDirectory(state.uri).remove({ idempotent: true });
    await ledger().remove();

    return [
      "AP-13/14 cleanup: both tokens -> notFound; repeated forget resolved; fixture and ledger removed.",
    ];
  },

  async liveAfterForget(onProgress: (lines: Array<string>) => void): Promise<Array<string>> {
    const state = await load();
    const b = state.tokens[1];
    check(b !== undefined, "Prepare AP-13 registrations first to create the AP-15 fixture.");
    const original = FileSystem.createDirectory(state.uri);
    const restored = await Picker.restore(b);
    check(restored.isDirectory, "Expected a restored directory.");
    const listed = (await restored.list()).find((child) => child.basename === "a.txt");
    check(listed !== undefined && !listed.isDirectory, "Expected a listed file.");
    const byUri = FileSystem.createFile(listed.uri);
    const handle = listed.open("readWrite");
    const lines = [state.uri, `B: ${b}`];

    try {
      const created = restored.createFile("held-child.txt");
      await created.writeText("held child\n");
      await Picker.forget(b);
      await missing(b);
      lines.push("B forgotten; future restore -> notFound.");
      onProgress([...lines]);
      check(
        (await original.list()).length === 2 && (await restored.list()).length === 2,
        "A held directory lost access.",
      );
      check((await listed.text()) === "AP-13 original\n", "Listed child lost access.");
      check((await byUri.text()) === "AP-13 original\n", "URI-created file lost access.");
      check((await created.text()) === "held child\n", "Created child lost access.");
      const bytes = new Uint8Array(handle.readBytes(15));
      check(
        String.fromCharCode(...bytes) === "AP-13 original\n",
        "The held handle could not read the original bytes.",
      );
      await listed.writeText("AP-15 edited\n");
      check(
        (await byUri.text()) === "AP-15 edited\n",
        "Post-forget writes did not reach the original.",
      );
      handle.seek(0);
      handle.writeBytes(new Uint8Array([88]).buffer);
      check(
        (await byUri.text()) === "XP-15 edited\n",
        "Post-forget handle write did not reach the original.",
      );
      const later = restored.createFile("after-forget.txt");
      await later.writeText("after forget\n");
      check((await later.text()) === "after forget\n", "Creating after forget failed.");
      await later.remove();
      await created.remove();
      lines.push(
        "Held original/restored directories, listed/created children, URI-created file and read/write handle remained usable.",
        "AP-15 PASS (sandbox holders only). External grant lifetime is not covered.",
      );
    } finally {
      handle.close();
    }

    lines.push("Handle explicitly closed. Clean up AP-13/14 next.");

    return lines;
  },
};
