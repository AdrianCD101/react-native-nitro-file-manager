// Tests the published CJS entry in lib/. The root `bun run test` builds it first; run that.
module.exports = {
  displayName: "consumer-mock",
  rootDir: __dirname,
  testEnvironment: "node",
  transform: {},
  clearMocks: true,
  restoreMocks: true,
  setupFiles: ["<rootDir>/../jest/setup.cjs"],
  testMatch: ["<rootDir>/__tests__/**/*.test.cjs"],
  moduleNameMapper: {
    "^react-native-nitro-file-manager$": "<rootDir>/../lib/commonjs/index.js",
    "^react-native-nitro-file-manager/mock$": "<rootDir>/../lib/commonjs/mock/index.js",
  },
};
