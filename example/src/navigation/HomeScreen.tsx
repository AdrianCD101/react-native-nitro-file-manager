import React, { useState } from "react";
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { DirectoryList, readDirectories } from "../fileSystem/DirectoryList";
import { readStorage, StorageCard } from "../fileSystem/StorageCard";
import { colors, mono, theme } from "../theme";
import { NavLinks } from "./NavLinks";
import { moduleRoutes, screenTestID } from "./routes";

function readSnapshot() {
  return { ...readStorage(), directories: readDirectories() };
}

export function HomeScreen(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState(readSnapshot);

  return (
    <SafeAreaView style={theme.screen}>
      <ScrollView
        contentContainerStyle={theme.content}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={() => setSnapshot(readSnapshot())}
            tintColor={colors.accent}
            colors={["#46672C"]}
          />
        }
      >
        <View style={styles.masthead}>
          <Text style={styles.wordmark}>NITRO / FILE MANAGER</Text>
          <Text style={styles.platform}>{Platform.OS === "ios" ? "iOS" : "Android"}</Text>
        </View>

        <View style={styles.intro}>
          <Text accessibilityRole="header" testID={screenTestID("Home")} style={styles.title}>
            Inside your app.
          </Text>
          <Text style={styles.subtitle}>Native storage, without the guesswork.</Text>
        </View>

        <NavLinks title="Modules" routes={moduleRoutes} />

        <View style={{ marginTop: 34 }}>
          <StorageCard {...snapshot} />
        </View>
        <DirectoryList directories={snapshot.directories} />

        <Text style={styles.footer}>Pull to refresh. Long-press a path to select it.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  masthead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
  },
  wordmark: { fontFamily: mono, fontSize: 10, letterSpacing: 1.5, color: colors.muted },
  platform: {
    fontFamily: mono,
    fontSize: 11,
    color: colors.accent,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  intro: { paddingTop: 40, paddingBottom: 12, gap: 10 },
  title: { fontSize: 36, fontWeight: "600", letterSpacing: -1.5, color: colors.text },
  subtitle: { fontSize: 15, lineHeight: 23, color: colors.muted },
  footer: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 30,
  },
});
