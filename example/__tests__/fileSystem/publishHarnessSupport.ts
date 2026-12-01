import { Platform } from "react-native";

/**
 * Shared fixtures for the Publish Harness suites: `publish.harness.ts` and its `.ios.` and
 * `.android.` platform files. Source only ASCII.
 */
export const CONTENT = "Publish fixture: the original stays intact.\n";

/** Android API 28 rejects every publish; the shared suite covers that refusal. */
export const supported = Platform.OS !== "android" || Platform.Version >= 29;
