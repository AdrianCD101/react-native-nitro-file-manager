const mock = () => require("../lib/commonjs/mock/index.js");

jest.mock("react-native-nitro-file-manager", mock);

// ESM mode has its own registry that jest.mock misses; both names share one CommonJS mock's state.
jest.unstable_mockModule("react-native-nitro-file-manager", mock);

jest.unstable_mockModule("react-native-nitro-file-manager/mock", mock);
