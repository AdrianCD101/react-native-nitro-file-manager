import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ActionButton } from "../../navigation/ActionButton";
import { colors } from "../../theme";
import { GallerySourceLifetimeChecks } from "../checks/GallerySourceLifetimeChecks";

const checks = new GallerySourceLifetimeChecks();

/** AG-7 iOS controls: local source, then a genuine scoped provider source via Files. */
export function GallerySourceLifetimeSection() {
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
      <Text style={styles.heading}>Local and picked provider sources · AG-7</Text>
      <Text style={styles.text}>
        Prepare, save a local source, then pick a real file through Files (kept open, not copied)
        and save it — proving scoped access lives through the whole save.
      </Text>
      <ActionButton
        testID="ag7-save-local"
        title="AG-7 save local source"
        disabled={running}
        onPress={() => {
          void run(() => checks.saveLocal());
        }}
      />
      <ActionButton
        testID="ag7-pick-and-save"
        title="AG-7 pick provider file and save"
        disabled={running}
        onPress={() => {
          void run(() => checks.pickAndSave());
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
