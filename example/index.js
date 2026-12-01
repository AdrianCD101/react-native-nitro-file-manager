/**
 * @format
 */

import { AppRegistry, LogBox } from "react-native";

import App from "./App";
import { name as appName } from "./app.json";

if (__DEV__) {
  LogBox.ignoreAllLogs(true);

  // RN's internal banner API; keep Fast Refresh active without overlays during QA.
  // oxlint-disable-next-line typescript/no-require-imports -- dev only: an import would ship it in release
  const DevLoadingView = require("react-native/Libraries/Utilities/DevLoadingView").default;
  DevLoadingView.hide();
  DevLoadingView.showMessage = () => {};
}

AppRegistry.registerComponent(appName, () => App);
