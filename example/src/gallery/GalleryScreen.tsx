import React, { useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";

import { ActionButton } from "../navigation/ActionButton";
import { NavLinks } from "../navigation/NavLinks";
import { galleryTestRoutes } from "../navigation/routes";
import { Screen } from "../navigation/Screen";
import { colors } from "../theme";
import { galleryFixtures } from "./checks/galleryFixtures";

type GalleryCheckResult = {
  request: number;
  kind: string;
  outcome: string;
  identifier: string;
  settlements: number;
  originalIntact: string;
  readback: string;
};

const root = () => FileSystem.createDirectory(`${FileSystem.cacheDirectory}gallery-example/`);

/** Local-fixture checks work without navigating Files. Saved iOS assets are removed in Photos. */
export function GallerySection() {
  const [status, setStatus] = useState("Prepare fixtures to start.");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Array<GalleryCheckResult>>([]);
  const running = useRef(false);
  const nextRequest = useRef(0);
  const destinations = useRef(new Set<string>());

  async function run(action: () => Promise<void>) {
    if (running.current) {
      return;
    }

    running.current = true;
    setBusy(true);

    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function prepare() {
    const directory = root();

    if (!directory.exists) {
      directory.create();
    }

    for (const fixture of Object.values(galleryFixtures)) {
      await FileSystem.createFile(`${directory.uri}${fixture.name}`).writeBase64(fixture.base64);
    }

    await FileSystem.createFile(`${directory.uri}notes.txt`).writeText("Gallery non-media fixture");
    setStatus("Gallery fixtures ready.");
  }

  async function save(kind: "image" | "video" | "non-media" | "missing") {
    nextRequest.current += 1;
    const request = nextRequest.current;

    const name =
      kind === "non-media"
        ? "notes.txt"
        : kind === "missing"
          ? "missing.png"
          : galleryFixtures[kind].name;

    const file = FileSystem.createFile(`${root().uri}${name}`);
    const before = file.exists ? await file.hash("sha256") : undefined;

    const result: GalleryCheckResult = {
      request,
      kind,
      outcome: "pending",
      identifier: "none",
      settlements: 0,
      originalIntact: "unchecked",
      readback: "not applicable",
    };

    try {
      const identifier = await Gallery.save(file);
      result.settlements += 1;
      result.outcome = "saved";
      result.identifier = identifier;
      destinations.current.add(identifier);
    } catch (error) {
      result.settlements += 1;
      result.outcome = `rejected: ${error instanceof FileSystemError ? error.code : String(error)}`;
    }

    // Verification failures must never be misreported as a second save settlement.
    try {
      result.originalIntact = String(
        before === undefined ? !file.exists : (await file.hash("sha256")) === before,
      );

      if (result.outcome === "saved") {
        result.readback =
          Platform.OS === "android"
            ? String((await FileSystem.createFile(result.identifier).hash("sha256")) === before)
            : "Inspect the blue image or one-second blue video in Photos.";
      }
    } catch (error) {
      result.readback = `verification failed: ${String(error)}`;
    }

    setResults((previous) => [result, ...previous]);
    setStatus(`Gallery ${kind} request ${request} finished.`);
  }

  async function cleanup() {
    if (Platform.OS === "android") {
      for (const uri of destinations.current) {
        await FileSystem.createFile(uri).remove({ idempotent: true });
        destinations.current.delete(uri);
      }
    }

    await root().remove({ idempotent: true });
    setStatus(
      Platform.OS === "ios"
        ? "Source fixtures removed. Delete the saved blue test assets in Photos; identifiers remain below."
        : "Source fixtures and this session’s saved media removed.",
    );
  }

  return (
    <View style={styles.section} testID="gallery-section">
      <Text style={styles.heading}>Gallery</Text>
      <Text style={styles.detail}>
        Save owned image/video fixtures. Each successful call adds a new asset.
      </Text>
      <Text style={styles.text} testID="gallery-status" accessibilityLiveRegion="polite">
        {status}
      </Text>
      <ActionButton
        testID="gallery-prepare"
        title="Prepare Gallery fixtures"
        disabled={busy}
        onPress={() => {
          void run(prepare);
        }}
      />
      <ActionButton
        testID="gallery-image"
        title="Save image"
        disabled={busy}
        onPress={() => {
          void run(() => save("image"));
        }}
      />
      <ActionButton
        testID="gallery-video"
        title="Save video"
        disabled={busy}
        onPress={() => {
          void run(() => save("video"));
        }}
      />
      <ActionButton
        testID="gallery-non-media"
        title="Try non-media file"
        disabled={busy}
        onPress={() => {
          void run(() => save("non-media"));
        }}
      />
      <ActionButton
        testID="gallery-missing"
        title="Try missing file"
        disabled={busy}
        onPress={() => {
          void run(() => save("missing"));
        }}
      />
      <ActionButton
        testID="gallery-cleanup"
        title="Clean up Gallery fixtures"
        disabled={busy}
        onPress={() => {
          void run(cleanup);
        }}
      />
      {results.map((result) => (
        <View key={result.request} style={styles.result}>
          {Object.entries(result).map(([field, value]) => (
            <Text
              style={styles.text}
              key={field}
              selectable
              testID={`gallery-${result.request}-${field}`}
            >
              {`gallery/${result.request} ${field}: ${value}`}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    padding: 20,
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heading: { fontSize: 22, fontWeight: "600", color: colors.text },
  text: { color: colors.text },
  detail: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  result: { gap: 6, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
});

/** Photos permission is iOS-only; source lifetime has a kept provider flow on iOS. */
const driversHere = Platform.OS === "ios" ? galleryTestRoutes : [];

export function GalleryScreen(): React.JSX.Element {
  return (
    <Screen route="Gallery" title="Gallery">
      {driversHere.length > 0 && <NavLinks title="QA driver screens" routes={driversHere} />}
      <GallerySection />
    </Screen>
  );
}
