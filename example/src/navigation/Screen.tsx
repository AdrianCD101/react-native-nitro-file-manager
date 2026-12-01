import React from "react";
import type { PropsWithChildren, ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, theme } from "../theme";
import { routeDescriptions, screenTestID } from "./routes";
import type { RouteName } from "./routes";

type Props = PropsWithChildren<{
  route: RouteName;
  title: string;
  meta?: string;
  /** Overrides the route's default one-line description. */
  description?: string;
  /**
   * Sticky driver controls. When set, the title, meta, description and this node sit in a
   * non-scrolling header above the scrolling children, so the `screen-<route>` id, the meta
   * and every button stay on screen (the September 23, 2026 driver layout). If the header is
   * taller than the screen (the POCO F2 Pro phone runs font scale 1.5 at density 490), it
   * shrinks to fit instead of pushing controls off screen; a driver can then wrap its buttons in
   * a ScrollView so they scroll inside the header while its verdict lines stay visible. When the
   * header fits, the layout is unchanged.
   */
  header?: ReactNode;
}>;

/** Page chrome for every screen: the header carries the `screen-<route>` destination identity. */
export function Screen({
  route,
  title,
  meta,
  description,
  header,
  children,
}: Props): React.JSX.Element {
  const heading = (
    <>
      <View style={[theme.sectionHeader, { marginTop: 8 }]}>
        <Text accessibilityRole="header" testID={screenTestID(route)} style={theme.screenTitle}>
          {title}
        </Text>
        {meta !== undefined && <Text style={theme.sectionMeta}>{meta}</Text>}
      </View>
      <Text style={theme.note}>{description ?? routeDescriptions[route]}</Text>
    </>
  );

  if (header === undefined) {
    return (
      <SafeAreaView edges={["bottom", "left", "right"]} style={theme.screen}>
        <ScrollView contentContainerStyle={theme.content} keyboardShouldPersistTaps="handled">
          {heading}
          {children}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={theme.screen}>
      <View style={[theme.content, styles.stickyHeader]}>
        {heading}
        {header}
      </View>
      {/* A stable id for the results scroller, so a flow can scope `scroll-to` to it. On iOS a
          role-only scope also matches the scroll indicators (AS-9 iOS, September 24, 2026). */}
      <ScrollView
        testID={`${screenTestID(route)}-results`}
        style={styles.results}
        contentContainerStyle={theme.content}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  stickyHeader: {
    // Shrinks only when the header alone is taller than the screen: the results scroller below
    // has a zero flex basis, so a long result list never takes height from the header.
    flexShrink: 1,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  results: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
});
