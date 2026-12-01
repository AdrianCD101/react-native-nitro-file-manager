import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ActionButton } from "../../navigation/ActionButton";
import { colors } from "../../theme";
import { GalleryBackendChecks } from "../checks/GalleryBackendChecks";

const checks = new GalleryBackendChecks();

/** AG-7 Android controls and current-action rows, kept together for recorded UI checks. */
export function GalleryBackendSection() {
  const [rows, setRows] = useState(["ag7 baseline: not prepared"]);
  const [running, setRunning] = useState(false);
  const inFlight = useRef(false);

  async function run(action: () => Promise<Array<string>>) {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);
    setRows(["ag7 operation: running"]);

    try {
      setRows(await action());
    } catch (error) {
      setRows([`ag7 error: ${String(error)}`]);
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }

  const prepare = useEffectEvent(() => {
    void run(() => checks.prepare());
  });

  // Owned fixtures are prepared when the screen mounts; flows await the ready rows.
  useEffect(() => {
    prepare();
  }, []);

  return (
    <View style={styles.section} testID="ag7-section">
      <Text style={styles.heading}>Local, content:// and asset:// sources · AG-7</Text>
      <Text style={styles.text}>
        Prepare, then save from a local file, a content:// source, and a bundled asset:// source.
        Each leg keeps its source available through the call and re-reads it after.
      </Text>
      <ActionButton
        testID="ag7-save-local"
        title="AG-7 save local"
        disabled={running}
        onPress={() => {
          void run(() => checks.saveLocal());
        }}
      />
      <ActionButton
        testID="ag7-save-content"
        title="AG-7 save content://"
        disabled={running}
        onPress={() => {
          void run(() => checks.saveContent());
        }}
      />
      <ActionButton
        testID="ag7-save-asset"
        title="AG-7 save asset://"
        disabled={running}
        onPress={() => {
          void run(() => checks.saveAsset());
        }}
      />
      <ActionButton
        testID="ag7-cleanup"
        title="Clean up AG-7"
        disabled={running}
        onPress={() => {
          void run(() => checks.cleanup());
        }}
      />
      <View style={styles.rows}>
        {rows.map((row) => (
          <Text key={row} style={styles.text}>
            {row}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingTop: 20 },
  heading: { color: colors.text, fontSize: 20, fontWeight: "600" },
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  rows: { gap: 4, paddingVertical: 12 },
});
