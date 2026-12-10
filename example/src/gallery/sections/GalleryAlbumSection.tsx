import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ActionButton } from "../../navigation/ActionButton";
import { colors } from "../../theme";
import { GalleryAlbumChecks } from "../checks/GalleryAlbumChecks";

type Row = { id: number; text: string };

export function GalleryAlbumSection() {
  // One per mount: each visit gets a fresh album title and its own saved list.
  const [checks] = useState(() => new GalleryAlbumChecks());
  const [rows, setRows] = useState<Array<Row>>([]);
  const [running, setRunning] = useState(false);
  const inFlight = useRef(false);
  const nextId = useRef(0);

  function append(texts: Array<string>) {
    const added = texts.map((text) => {
      nextId.current += 1;

      return { id: nextId.current, text };
    });

    setRows((previous) => [...added, ...previous]);
  }

  // Newest action first, right under the buttons, so its verdict is on screen without scrolling.
  async function run(action: () => Promise<Array<string>>) {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setRunning(true);

    try {
      append(await action());
    } catch (error) {
      append([`ag9 error: ${String(error)}`]);
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }

  const prepare = useEffectEvent(() => {
    void run(() => checks.prepare());
  });

  useEffect(() => {
    prepare();

    return () => {
      void checks.removeSource();
    };
  }, [checks]);

  return (
    <View style={styles.section} testID="ag9-section">
      <Text style={styles.heading}>Photos albums: upgrade and Limited access · AG-9</Text>
      <Text style={styles.text}>
        Reset the Photos permission before each run, then save in the order the run needs. Album
        saves go to the album {checks.album}.
      </Text>
      <ActionButton
        testID="ag9-save-plain"
        title="AG-9 plain save"
        disabled={running}
        onPress={() => {
          void run(() => checks.save("ag9 plain"));
        }}
      />
      <ActionButton
        testID="ag9-save-album"
        title="AG-9 album save"
        disabled={running}
        onPress={() => {
          void run(() => checks.save("ag9 album", { ios: { album: checks.album } }));
        }}
      />
      <ActionButton
        testID="ag9-read"
        title="AG-9 read back"
        disabled={running}
        onPress={() => {
          void run(() => checks.readBack());
        }}
      />
      <ActionButton
        testID="ag9-cleanup"
        title="Clean up AG-9"
        disabled={running}
        onPress={() => {
          void run(() => checks.cleanup());
        }}
      />
      <View style={styles.rows}>
        {rows.map((row) => (
          <Text key={row.id} style={styles.text}>
            {row.text}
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
