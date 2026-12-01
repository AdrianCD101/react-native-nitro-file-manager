const { DefaultReporter } = require("@jest/reporters");

// React Native logs this line each time the app starts, which is once per test file.
const APP_START = /^Running "NitroFileManagerExample" with /;

/**
 * Jest's default reporter, minus the app-start line. Harness attaches the app's console output
 * to each test file when `forwardClientLogs` is on (rn-harness.config.mjs); this prints it under
 * the file's result.
 */
module.exports = class HarnessReporter extends DefaultReporter {
  printTestFileHeader(testPath, config, result) {
    const entries = (result.console ?? []).filter((entry) => !APP_START.test(entry.message));
    result.console = entries.length > 0 ? entries : undefined;
    super.printTestFileHeader(testPath, config, result);
  }
};
