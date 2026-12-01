import { createNativeStackNavigator } from "@react-navigation/native-stack";

import type { RootStackParamList } from "./routes";

/** One stack shared by App.tsx and the module screen groups. */
export const Stack = createNativeStackNavigator<RootStackParamList>();
