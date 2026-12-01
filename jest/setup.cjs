const mock = () => require("../lib/commonjs/mock/index.js");

jest.mock("react-native-nitro-file-manager", mock);

// Jest's native ES module mode keeps its own registry, which jest.mock doesn't reach. Both names
// go to the one CommonJS mock there, so the root and /mock share their state.
jest.unstable_mockModule("react-native-nitro-file-manager", mock);

jest.unstable_mockModule("react-native-nitro-file-manager/mock", mock);
