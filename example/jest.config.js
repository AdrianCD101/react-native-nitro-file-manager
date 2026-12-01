module.exports = {
  projects: [
    {
      displayName: "unit",
      rootDir: __dirname,
      preset: "@react-native/jest-preset",
      clearMocks: true,
      restoreMocks: true,
      testMatch: ["<rootDir>/__tests__/**/*.(test|spec).(js|jsx|ts|tsx)"],
      testPathIgnorePatterns: [String.raw`\.harness\.`, "/__tests__/support/"],
      moduleNameMapper: {
        "^react-native-nitro-file-manager/mock$": "<rootDir>/../lib/commonjs/mock/index.js",
        "^react-native-nitro-file-manager/jest/setup$": "<rootDir>/../jest/setup.cjs",
      },
    },
    require("./jest.mock.config.cjs"),
  ],
};
