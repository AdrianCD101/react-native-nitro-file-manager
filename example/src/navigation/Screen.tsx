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
  description?: string;
  // Sticky above the scrolling children. A header taller than the screen (font scale 1.5 on the
  // POCO F2 Pro) shrinks to fit; a driver can scroll its buttons inside it.
  header?: ReactNode;
}>;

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
    // The results scroller has a zero flex basis, so only a too-tall header shrinks.
    flexShrink: 1,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  results: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
});
