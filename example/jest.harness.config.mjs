export default {
  preset: "react-native-harness",
  testMatch: ["<rootDir>/__tests__/**/*.harness.{js,jsx,ts,tsx}"],
  setupFiles: ["<rootDir>/harness.setup.js"],
  // The network suites talk to a fixture server on the host machine.
  globalSetup: "<rootDir>/harness.globalSetup.mjs",
  globalTeardown: "<rootDir>/harness.globalTeardown.mjs",
  // Each file's result with the app's console output under it, then Jest's summary.
  reporters: ["<rootDir>/harnessReporter.cjs", "summary"],
};
