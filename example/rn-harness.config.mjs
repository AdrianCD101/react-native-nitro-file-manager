import { androidEmulator, androidPlatform } from "@react-native-harness/platform-android";
import { applePlatform, appleSimulator } from "@react-native-harness/platform-apple";

const config = {
  entryPoint: "./index.js",
  appRegistryComponentName: "NitroFileManagerExample",
  forwardClientLogs: true,
  permissions: true,
  resetEnvironmentBetweenTestFiles: "runtime",
  runners: [
    androidPlatform({
      name: "android",
      device: androidEmulator(process.env.AVD_NAME ?? "Pixel_10", {
        apiLevel: Number(process.env.DEVICE_API_LEVEL ?? "37"),
        profile: process.env.DEVICE_PROFILE ?? "pixel_10",
        diskSize: process.env.AVD_DISK_SIZE ?? "1G",
        heapSize: process.env.AVD_HEAP_SIZE ?? "1G",
        snapshot: {
          enabled: process.env.CI === "true",
        },
      }),
      bundleId: "com.nitrofilemanagerexample",
    }),
    applePlatform({
      name: "ios",
      device: appleSimulator(
        process.env.DEVICE_MODEL ?? "iPhone 18 Pro",
        process.env.IOS_VERSION ?? "27.2",
      ),
      bundleId: "com.nitrofilemanagerexample",
    }),
  ],
  defaultRunner: "android",
  bridgeTimeout: 300_000,
  // The Phase 4 large-file and handle suites work on 100 MB and 1000 handles per test.
  testTimeout: 180_000,
};

export default config;
