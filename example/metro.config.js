const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const path = require("node:path");

const root = path.resolve(__dirname, "..");

/**
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  watchFolders: [root],
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
