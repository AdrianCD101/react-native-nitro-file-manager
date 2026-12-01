const path = require("node:path");

const pak = require("../package.json");

module.exports = (api) => {
  api.cache(true);

  return {
    presets: ["module:@react-native/babel-preset"],
    plugins: [
      [
        "module-resolver",
        {
          extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
          alias: {
            [`^${pak.name}$`]: path.join(__dirname, "..", pak.source),
            // The test hooks are not in the package (ADR-0037), so Metro reads them from their source.
            [`^${pak.name}/src/testing$`]: path.join(__dirname, "..", "test-hooks", "testing"),
          },
        },
      ],
    ],
  };
};
