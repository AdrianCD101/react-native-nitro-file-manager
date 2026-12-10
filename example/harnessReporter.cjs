const { DefaultReporter } = require("@jest/reporters");

// React Native logs this line each time the app starts, which is once per test file.
const APP_START = /^Running "NitroFileManagerExample" with /;

/** Drops the app-start line from the console output Harness attaches with `forwardClientLogs`. */
module.exports = class HarnessReporter extends DefaultReporter {
  printTestFileHeader(testPath, config, result) {
    const entries = (result.console ?? []).filter((entry) => !APP_START.test(entry.message));
    result.console = entries.length > 0 ? entries : undefined;
    super.printTestFileHeader(testPath, config, result);
  }
};
