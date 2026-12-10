import {
  HARNESS_OTHER_ORIGIN_PORTS,
  HARNESS_SERVER_PORTS,
  startHarnessServer,
} from "./harness-server.mjs";

/** Reads `--harnessRunner` as the Harness CLI does. */
function runnerName(argv) {
  const index = argv.indexOf("--harnessRunner");

  if (index !== -1) {
    return argv[index + 1];
  }

  const inline = argv.find((argument) => argument.startsWith("--harnessRunner="));

  // The default runner in rn-harness.config.mjs.
  return inline === undefined ? "android" : inline.slice("--harnessRunner=".length);
}

// The second port is another origin for redirects. Ports are per runner, so concurrent iOS and
// Android runs never share a server; a taken port is an earlier run's server, used instead.
export default async function globalSetup() {
  const runner = runnerName(process.argv);
  const port = HARNESS_SERVER_PORTS[runner];

  if (port === undefined) {
    throw new Error(`No fixture server port for the Harness runner "${runner}"`);
  }

  globalThis.__HARNESS_SERVERS__ = [];

  for (const each of [port, HARNESS_OTHER_ORIGIN_PORTS[runner]]) {
    try {
      globalThis.__HARNESS_SERVERS__.push(await startHarnessServer(each));
    } catch (error) {
      if (error?.code !== "EADDRINUSE") {
        throw error;
      }
    }
  }
}
