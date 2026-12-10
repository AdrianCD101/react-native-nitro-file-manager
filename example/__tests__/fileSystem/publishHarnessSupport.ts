import { Platform } from "react-native";

export const CONTENT = "Publish fixture: the original stays intact.\n";

// Android API 28 rejects every publish; the shared suite covers that refusal.
export const supported = Platform.OS !== "android" || Platform.Version >= 29;
