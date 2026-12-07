import {
  HARNESS_OTHER_ORIGIN_PORTS,
  HARNESS_SERVER_PORTS,
  startHarnessServer,
} from "./harness-server.mjs";

/** The runner this Harness run targets: `--harnessRunner <name>`, as the Harness CLI reads it. */
function runnerName(argv) {
  const index = argv.indexOf("--harnessRunner");

  if (index !== -1) {
    return argv[index + 1];
  }

  const inline = argv.find((argument) => argument.startsWith("--harnessRunner="));

  // The default runner in rn-harness.config.mjs.
  return inline === undefined ? "android" : inline.slice("--harnessRunner=".length);
}

// Starts this runner's fixture server on its two ports, the second being another origin for
// redirects. Each runner has its own ports, so an iOS and an Android run at the same time never
// share or stop each other's server. If a port is taken, a server from an earlier run is still
// listening, and it is used instead.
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
