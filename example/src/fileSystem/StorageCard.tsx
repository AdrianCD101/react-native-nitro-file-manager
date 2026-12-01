import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { FileSystem } from "react-native-nitro-file-manager";

import { mono } from "../theme";

export type StorageSnapshot = {
  storage?: { total: number; available: number };
  storageError?: string;
};

export function readStorage(): StorageSnapshot {
  try {
    const total = FileSystem.getTotalDiskSpace();
    const available = FileSystem.getAvailableDiskSpace();

    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(available) || available < 0) {
      throw new Error("The device returned an invalid storage capacity.");
    }

    return { storage: { total, available } };
  } catch (error) {
    return { storageError: error instanceof Error ? error.message : String(error) };
  }
}

function formatBytes(bytes: number): string {
  const gib = bytes / 1024 ** 3;

  return gib >= 1 ? `${gib.toFixed(1)} GiB` : `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

/** The device-storage summary: a synchronous native query rendered as a meter. */
export function StorageCard({ storage, storageError }: StorageSnapshot): React.JSX.Element {
  const availablePercent = storage
    ? Math.min(100, Math.max(0, (storage.available / storage.total) * 100))
    : 0;

  return (
    <View style={styles.storageCard}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardLabel}>DEVICE STORAGE</Text>
        <View style={styles.nativeBadge}>
          <View style={styles.dot} />
          <Text style={styles.badgeText}>Native query</Text>
        </View>
      </View>
      {storage ? (
        <>
          <Text style={styles.capacity}>{formatBytes(storage.available)}</Text>
          <Text style={styles.capacityDetail}>available on the app&apos;s volume</Text>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Available device storage"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(availablePercent) }}
            style={styles.meter}
          >
            <View style={[styles.meterFill, { width: `${availablePercent}%` }]} />
          </View>
          <View style={styles.storageLegend}>
            <Text style={styles.legendText}>{Math.round(availablePercent)}% available</Text>
            <Text style={styles.legendText}>{formatBytes(storage.total)} total</Text>
          </View>
        </>
      ) : (
        <View style={styles.storageFailure}>
          <Text style={styles.failureTitle}>Storage unavailable</Text>
          <Text selectable style={styles.storageError}>
            {storageError}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  storageCard: { backgroundColor: "#C4F58A", padding: 24, borderRadius: 20 },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  cardLabel: { fontFamily: mono, fontSize: 10, letterSpacing: 1.2, color: "#29421B" },
  nativeBadge: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#29421B" },
  badgeText: { fontSize: 11, color: "#29421B" },
  capacity: {
    fontSize: 44,
    fontWeight: "600",
    letterSpacing: -2,
    color: "#172710",
    marginTop: 28,
    fontVariant: ["tabular-nums"],
  },
  capacityDetail: { fontSize: 13, lineHeight: 20, color: "#365125", marginTop: 4 },
  meter: {
    height: 8,
    backgroundColor: "#A4CF70",
    borderRadius: 4,
    overflow: "hidden",
    marginTop: 24,
  },
  meterFill: { height: "100%", backgroundColor: "#29421B", borderRadius: 4 },
  storageLegend: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
    marginTop: 10,
  },
  legendText: { fontSize: 11, color: "#365125", fontVariant: ["tabular-nums"] },
  storageFailure: { marginTop: 24, gap: 8 },
  failureTitle: { fontSize: 22, fontWeight: "600", color: "#172710" },
  storageError: { color: "#533019", lineHeight: 20, fontSize: 13 },
});
