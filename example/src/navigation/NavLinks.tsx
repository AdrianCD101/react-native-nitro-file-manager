import { CommonActions, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors, mono, theme } from "../theme";
import { navTestID, routeDescriptions, routeLabels } from "./routes";
import type { RootStackParamList, RouteName } from "./routes";

type Props = {
  title: string;
  routes: ReadonlyArray<Exclude<RouteName, "Home">>;
  /** Label-only rows with tighter padding, so a module's whole driver list fits without scrolling. */
  compact?: boolean;
};

/** A titled list of `nav-<route>` links; Home lists modules, a module lists its test screens. */
export function NavLinks({ title, routes, compact = false }: Props): React.JSX.Element {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <>
      <View style={theme.sectionHeader}>
        <Text accessibilityRole="header" style={theme.sectionTitle}>
          {title}
        </Text>
        <Text style={theme.sectionMeta}>{routes.length} screens</Text>
      </View>
      <View style={theme.directoryList}>
        {routes.map((route, index) => (
          <Pressable
            key={route}
            testID={navTestID(route)}
            accessibilityRole="link"
            onPress={() => navigation.dispatch(CommonActions.navigate(route))}
            style={({ pressed }) => [
              styles.link,
              compact && styles.compactLink,
              index > 0 && theme.divider,
              pressed && { backgroundColor: colors.surfacePressed },
            ]}
          >
            <View style={styles.linkBody}>
              <Text style={theme.directoryTitle}>{routeLabels[route]}</Text>
              {!compact && <Text style={theme.directoryDetail}>{routeDescriptions[route]}</Text>}
            </View>
            <Text style={styles.linkPath}>›</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  link: {
    padding: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  compactLink: { paddingVertical: 10 },
  linkBody: { flex: 1, gap: 4 },
  linkPath: { fontFamily: mono, fontSize: 11, color: colors.muted },
});
