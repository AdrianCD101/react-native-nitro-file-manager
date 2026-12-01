import React, { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { FileSystem } from "react-native-nitro-file-manager";
import type { EntryInfo } from "react-native-nitro-file-manager";

import { ActionButton } from "../navigation/ActionButton";
import { NavLinks } from "../navigation/NavLinks";
import { Screen } from "../navigation/Screen";
import { theme } from "../theme";

type Location = "documentDirectory" | "cacheDirectory" | "externalFilesDirectory";

type Snapshot =
  | { status: "idle" }
  | { status: "loading"; uri: string }
  | { status: "loaded"; uri: string; entries: Array<EntryInfo> }
  | { status: "error"; message: string };

/** Read-only showcase of immediate-child metadata snapshots on both platforms. */
export function ListingScreen(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<Snapshot>({ status: "idle" });
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function list(location: Location) {
    if (running.current) {
      return;
    }

    running.current = true;

    try {
      const uri = FileSystem[location];

      if (uri === undefined) {
        throw new Error("This storage location is unavailable.");
      }

      setSnapshot({ status: "loading", uri });
      const entries = await FileSystem.createDirectory(uri).listInfo();

      if (mounted.current) {
        setSnapshot({ status: "loaded", uri, entries });
      }
    } catch (error) {
      if (mounted.current) {
        setSnapshot({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      running.current = false;
    }
  }

  return (
    <Screen route="Listing" title="Listing metadata">
      <NavLinks title="QA drivers" routes={["Publish"]} />
      <Text style={theme.note}>
        Choose an app directory to view its immediate children. List it again to refresh the
        metadata snapshot.
      </Text>
      <View style={theme.buttonGrid}>
        <ActionButton
          title="List Documents"
          testID="listing-documents"
          disabled={snapshot.status === "loading"}
          onPress={() => {
            void list("documentDirectory");
          }}
        />
        <ActionButton
          title="List cache"
          testID="listing-cache"
          disabled={snapshot.status === "loading"}
          onPress={() => {
            void list("cacheDirectory");
          }}
        />
        {Platform.OS === "android" && (
          <ActionButton
            title="List external files"
            testID="listing-external-files"
            disabled={snapshot.status === "loading"}
            onPress={() => {
              void list("externalFilesDirectory");
            }}
          />
        )}
      </View>
      {snapshot.status === "error" && (
        <Text accessibilityLiveRegion="polite" style={theme.error}>
          {snapshot.message}
        </Text>
      )}
      {(snapshot.status === "loading" || snapshot.status === "loaded") && (
        <Text selectable style={theme.path}>
          {snapshot.uri}
        </Text>
      )}
      {snapshot.status === "loading" && <Text style={theme.note}>Loading entries…</Text>}
      {snapshot.status === "loaded" && (
        <>
          <Text style={theme.sectionMeta}>
            {snapshot.entries.length === 0
              ? "This directory is empty. Choose another directory to view its entries."
              : `${snapshot.entries.length} entries`}
          </Text>
          {snapshot.entries.map((entry) => (
            <View key={entry.uri} style={theme.directory}>
              <Text selectable style={theme.path}>
                {JSON.stringify(entry, null, 2)}
              </Text>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}
