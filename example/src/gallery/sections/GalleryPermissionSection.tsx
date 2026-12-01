import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ActionButton } from "../../navigation/ActionButton";
import { colors } from "../../theme";
import { GalleryPermissionChecks } from "../checks/GalleryPermissionChecks";

const checks = new GalleryPermissionChecks();

/**
 * AG-3 iOS controls and current-action rows. Each save button attempts the real Gallery.save
 * call; the actual authorization state (not-determined / granted / denied) must be set from
 * outside (settings-permissions, or answering the real system prompt) before pressing it.
 */
export function GalleryPermissionSection() {
  const [rows, setRows] = useState(["ag3 baseline: not prepared"]);
  const [running, setRunning] = useState(false);
  const inFlight = useRef(false);

  async function run(action: () => Promise<Array<string>>) {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);
    setRows(["ag3 operation: running"]);

    try {
      setRows(await action());
    } catch (error) {
      setRows([`ag3 error: ${String(error)}`]);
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
    <View style={styles.section} testID="ag3-section">
      <Text style={styles.heading}>Photos permission: grant, deny, recovery · AG-3</Text>
      <Text style={styles.text}>
        Prepare, then save. Drive the actual Photos authorization state from outside this driver
        (settings-permissions, or the real system prompt) before each save.
      </Text>
      <ActionButton
        testID="ag3-save-grant"
        title="AG-3 save (grant path)"
        disabled={running}
        onPress={() => {
          void run(() => checks.save("ag3-grant"));
        }}
      />
      <ActionButton
        testID="ag3-save-deny"
        title="AG-3 save (deny path)"
        disabled={running}
        onPress={() => {
          void run(() => checks.save("ag3-deny"));
        }}
      />
      <ActionButton
        testID="ag3-save-recovery"
        title="AG-3 save (recovery path)"
        disabled={running}
        onPress={() => {
          void run(() => checks.save("ag3-recovery"));
        }}
      />
      <ActionButton
        testID="ag3-cleanup"
        title="Clean up AG-3"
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
