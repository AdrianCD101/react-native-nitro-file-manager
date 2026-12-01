import React from "react";
import { Text, View } from "react-native";
import { FileSystem } from "react-native-nitro-file-manager";

import { theme } from "../theme";

const locations = [
  ["cacheDirectory", "Cache", "Temporary files. The OS may clear this directory."],
  ["documentDirectory", "Documents", "Persistent files owned by this app."],
  ["bundleDirectory", "Bundle", "Read-only resources shipped with the app."],
  ["libraryDirectory", "Library", "App support files and local settings."],
  ["externalCacheDirectory", "External cache", "App-specific cache on external storage."],
  [
    "externalFilesDirectory",
    "External files",
    "Persistent app-specific files on external storage.",
  ],
  ["downloadDirectory", "Downloads", "Public storage location; write access is not granted."],
  ["dcimDirectory", "Camera", "Public camera media location."],
  ["picturesDirectory", "Pictures", "Public image storage location."],
  ["moviesDirectory", "Movies", "Public video storage location."],
  ["musicDirectory", "Music", "Public audio storage location."],
] as const;

export type DirectoryEntry = {
  key: string;
  title: string;
  detail: string;
  uri?: string;
  error?: string;
};

export function readDirectories(): Array<DirectoryEntry> {
  const directories: Array<DirectoryEntry> = [];

  for (const [key, title, detail] of locations) {
    try {
      const uri = FileSystem[key];

      if (uri !== undefined) {
        directories.push({ key, title, detail, uri });
      }
    } catch (error) {
      directories.push({
        key,
        title,
        detail,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  try {
    for (const [group, uri] of Object.entries(FileSystem.appleSharedContainers)) {
      directories.push({ key: group, title: "Shared container", detail: group, uri });
    }
  } catch (error) {
    directories.push({
      key: "shared-error",
      title: "Shared containers",
      detail: "App Groups",
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return directories;
}

export function DirectoryList({ directories }: { directories: Array<DirectoryEntry> }) {
  return (
    <>
      <View style={theme.sectionHeader}>
        <Text accessibilityRole="header" style={theme.sectionTitle}>
          Directories
        </Text>
        <Text style={theme.sectionMeta}>{directories.length} locations</Text>
      </View>
      <View style={theme.directoryList}>
        {directories.map((directory, index) => (
          <View key={directory.key} style={[theme.directory, index > 0 && theme.divider]}>
            <View style={theme.directoryHeading}>
              <Text style={theme.directoryNumber}>{String(index + 1).padStart(2, "0")}</Text>
              <Text style={theme.directoryTitle}>{directory.title}</Text>
            </View>
            <Text style={theme.directoryDetail}>{directory.detail}</Text>
            <Text selectable style={[theme.path, directory.error !== undefined && theme.error]}>
              {directory.error ?? directory.uri}
            </Text>
          </View>
        ))}
      </View>
    </>
  );
}
