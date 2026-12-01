import type { LinkingOptions } from "@react-navigation/native";

import { routePaths, scheme } from "./routes";
import type { RootStackParamList } from "./routes";

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [`${scheme}://`],
  config: {
    screens: routePaths,
  },
};
