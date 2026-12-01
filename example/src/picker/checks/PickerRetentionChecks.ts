import { FileSystem, Picker } from "react-native-nitro-file-manager";
import {
  array,
  check as checkValue,
  literal,
  maxLength,
  object,
  pipe,
  safeParse,
  string,
} from "valibot";

const expectedText = "First report fixture\n";

const expectedHash = "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867";

type Pick = <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>;

function ledgerFile() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}ap10-retention-check.json`);
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`AP-10: ${message}`);
  }
}

function ownedUriSchema() {
  const prefix = `${FileSystem.cacheDirectory}NitroFileManagerPicker/imports/`;

  return pipe(
    string("Invalid ledger URI."),
    checkValue(
      (uri) => uri.startsWith(prefix),
      "Ledger URI is outside this installation's iOS picker imports.",
    ),
    checkValue(
      (uri) => /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/report\.txt$/.test(uri.slice(prefix.length)),
      "Ledger URI is not a test report import; refusing to modify it.",
    ),
  );
}

function checkOwnedUri(uri: string): void {
  const result = safeParse(ownedUriSchema(), uri);

  if (!result.success) {
    throw new Error(`AP-10: ${result.issues[0].message}`);
  }
}

async function readLedger(): Promise<Array<string>> {
  const ledger = ledgerFile();
  const info = ledger.info();

  if (!info.exists) {
    return [];
  }

  check(info.size !== undefined && info.size <= 4096, "Unexpected ledger size.");
  const value: unknown = JSON.parse(await ledger.text());

  const schema = object(
    {
      version: literal(1, "Unsupported ledger version."),
      uris: pipe(
        array(ownedUriSchema(), "Invalid URI list."),
        maxLength(2, "Invalid URI list."),
        checkValue((uris) => new Set(uris).size === uris.length, "Ledger contains duplicate URIs."),
      ),
    },
    "Invalid ledger.",
  );

  const result = safeParse(schema, value);

  if (!result.success) {
    throw new Error(`AP-10: ${result.issues[0].message}`);
  }

  return result.output.uris;
}

async function verifyFiles(uris: Array<string>): Promise<Array<string>> {
  const lines: Array<string> = [];

  for (const uri of uris) {
    const file = FileSystem.createFile(uri);
    check(file.info().size === 21, `Retained copy has the wrong size: ${uri}`);
    check((await file.hash("sha256")) === expectedHash, `Retained copy hash changed: ${uri}`);
    check((await file.text()) === expectedText, `Retained copy text changed: ${uri}`);
    lines.push(uri, `sha256: ${expectedHash}`);
  }

  return lines;
}

/** iOS USB-only test driver; the UI's existing run/pick helpers serialize and cancel it. */
export const retentionChecks = {
  async importCopy(pick: Pick): Promise<Array<string>> {
    const uris = await readLedger();
    check(uris.length < 2, "Two copies are already recorded. Verify, then clean up AP-10.");
    await verifyFiles(uris);
    const file = await pick((signal) => Picker.pickFile({ mode: "copy", signal }));

    if (file === undefined) {
      return ["dismissed; AP-10 ledger unchanged"];
    }

    checkOwnedUri(file.uri);
    check(!uris.includes(file.uri), "The picker reused a previous import URI.");

    try {
      await verifyFiles([file.uri]);
    } catch (error) {
      // This is a newly returned cache copy, never its selected original.
      try {
        await file.remove({ idempotent: true });
      } catch (cleanupError) {
        throw new Error(
          `${String(error)}; cleanup failed for ${file.uri}: ${String(cleanupError)}`,
          {
            cause: cleanupError,
          },
        );
      }

      throw error;
    }

    const next = [...uris, file.uri];

    // Save before rechecking older copies so a failed assertion still permits cleanup.
    try {
      await ledgerFile().writeText(JSON.stringify({ version: 1, uris: next }));
    } catch (error) {
      throw new Error(
        `AP-10 ledger write failed; retain these URIs for cleanup: ${next.join(", ")}; ${String(error)}`,
        { cause: error },
      );
    }

    const evidence = await verifyFiles(next);

    return [
      `AP-10: ${next.length}/2 copies saved and verified.`,
      next.length === 1
        ? "Restart the app process, then Verify AP-10 retained copies before importing again."
        : "Both copies still match after the later import. Relaunch evidence must be recorded separately.",
      ...evidence,
    ];
  },

  async verify(): Promise<Array<string>> {
    const uris = await readLedger();
    check(uris.length > 0, "Import an AP-10 copy first.");

    return [
      `AP-10: ${uris.length} retained ${uris.length === 1 ? "copy" : "copies"} verified from the durable ledger.`,
      ...(await verifyFiles(uris)),
    ];
  },

  async cleanup(): Promise<Array<string>> {
    const uris = await readLedger();

    for (const uri of uris) {
      const file = FileSystem.createFile(uri);
      await file.remove({ idempotent: true });
      check(!file.info().exists, `Copy still exists after cleanup: ${uri}`);
    }

    await ledgerFile().remove({ idempotent: true });

    return [`AP-10: ${uris.length} tracked copy files and the durable ledger removed.`];
  },
};
