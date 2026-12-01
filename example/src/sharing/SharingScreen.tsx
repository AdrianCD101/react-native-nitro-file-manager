import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { FileSystem, Picker, Sharing } from "react-native-nitro-file-manager";
import type {
  File,
  ShareOptions,
  ShareProgress,
  ShareResult,
} from "react-native-nitro-file-manager";

import { NavLinks } from "../navigation/NavLinks";
import { sharingTestRoutes } from "../navigation/routes";
import { Screen } from "../navigation/Screen";
import { colors } from "../theme";

/** One share outcome in the log. The id keeps its key when newer outcomes push it down. */
interface LogLine {
  id: number;
  text: string;
}

/** Manual OS-sheet driver. Selecting sources and sharing are separate actions so
 * the picker has actually dismissed before the share presentation is requested. */
export function SharingSection(): React.JSX.Element {
  const [picked, setPicked] = useState<Array<File>>([]);
  const [progress, setProgress] = useState<ShareProgress | undefined>();
  const [log, setLog] = useState<Array<LogLine>>([]);
  const nextLogId = useRef(0);
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  const run = async (action: (signal: AbortSignal) => Promise<string>) => {
    if (controller.current !== undefined) {
      return;
    }

    const current = new AbortController();
    controller.current = current;
    setRunning(true);
    setProgress(undefined);

    try {
      const outcome = await action(current.signal).catch(String);

      if (mounted.current) {
        const line = { id: nextLogId.current, text: outcome };
        nextLogId.current += 1;
        setLog((entries) => [line, ...entries].slice(0, 6));
      }
    } finally {
      if (controller.current === current) {
        controller.current = undefined;
      }

      if (mounted.current) {
        setRunning(false);
      }
    }
  };

  const notify = (value: ShareProgress) => {
    if (mounted.current) {
      setProgress(value);
    }
  };

  const actions = {
    "Share sample": () => run((signal) => shareSample(signal, notify)),
    "Share duplicate names": () => run((signal) => shareDuplicateNames(signal, notify)),
    "Share with text and subject": () =>
      run((signal) => shareSample(signal, notify, sampleMessage)),
    "Share batch with text and subject": () =>
      run((signal) => shareDuplicateNames(signal, notify, sampleMessage)),
    "Share with subject only": () =>
      run((signal) => shareSample(signal, notify, { subject: sampleMessage.subject })),
    "Try competing shares": () => run((signal) => shareCompeting(signal, notify)),
    "Choose files to share": () =>
      run(async (signal) => {
        const files = await Picker.pickFiles({ mode: "open", signal });

        if (mounted.current) {
          setPicked(files);
        }

        return `${files.length} source files selected. Use Share chosen files after the picker closes.`;
      }),
    "Share chosen files": () =>
      run(async (signal) => {
        const result = await Sharing.share(picked, { signal, onProgress: notify });

        return `${describeResult(result)}. Original picked files were not edited or removed.`;
      }),
    "Open chosen file": () =>
      run(async () => {
        const file = picked[0];

        if (file === undefined || picked.length !== 1) {
          return "Choose one PDF or image first.";
        }

        const result = await Sharing.open(file);

        return `${describeResult(result)}: ${file.basename}. Original retained; recipient reads may continue.`;
      }),
    "Try competing open and share": () =>
      run(async (signal) => {
        const file = picked[0];

        if (file === undefined || picked.length !== 1) {
          return "Choose one file first.";
        }

        const results = await Promise.allSettled([
          Sharing.open(file),
          Sharing.share(file, { signal }),
        ]);

        return results.map(describeSettled).join("\n");
      }),
    "Cancel preparation": () => controller.current?.abort(),
  };

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>
        Sharing
      </Text>
      <Text style={styles.note}>
        Share copies files; Open uses the original. Keep originals available after opening. Cancel
        affects share preparation only. A resolved call means handoff or dismissal, not delivery.
      </Text>
      <Text style={styles.note} testID="sharing-selected-files">
        {picked.length === 0
          ? "No files selected."
          : picked.map((file) => file.basename).join(", ")}
      </Text>
      <View style={styles.buttons}>
        {labels.map((label) => {
          const needsOneFile =
            label === "Open chosen file" || label === "Try competing open and share";

          const nothingChosen =
            (label === "Share chosen files" && picked.length === 0) ||
            (needsOneFile && picked.length !== 1);

          const disabled = label === "Cancel preparation" ? !running : running || nothingChosen;

          return (
            <Pressable
              key={label}
              testID={`sharing-${label.toLowerCase().replaceAll(" ", "-")}`}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => actions[label]()}
              style={({ pressed }) => [
                styles.button,
                disabled && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.buttonText}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {progress !== undefined && (
        <Text style={styles.note}>
          {progress.bytesCopied} / {progress.totalBytes ?? "?"} bytes; {progress.filesCopied} /{" "}
          {progress.totalFiles} files prepared
        </Text>
      )}
      {log.map((line) => (
        <Text key={line.id} selectable style={styles.log}>
          {line.text}
        </Text>
      ))}
    </View>
  );
}

type Notify = (value: ShareProgress) => void;

const SAMPLE_REMOVED =
  "Sample originals removed; verify the receiving app can still read its attachments.";

/** `Handed off to <activity>` or `Dismissed`, matching the manual checklist assertions. */
function describeResult(result: ShareResult): string {
  if (result.outcome === "dismissed") {
    return "Dismissed";
  }

  return `Handed off to ${result.activity ?? "an unreported target"}`;
}

/** Two same-named reports in a throwaway cache directory, removed after `work`. */
async function withSampleReports<T>(work: (first: File, second: File) => Promise<T>): Promise<T> {
  const root = FileSystem.createDirectory(
    `${FileSystem.cacheDirectory}sharing-example-${Date.now()}/`,
  );

  root.create();

  try {
    const first = root.createDirectory("first").createFile("report.txt");
    await first.writeText("First report: native prepared copy.\n");
    const second = root.createDirectory("second").createFile("report.txt");
    await second.writeText("Second report: same name, different contents.\n");

    return await work(first, second);
  } finally {
    await root.remove({ idempotent: true });
  }
}

const sampleMessage = {
  text: "Share text body: résumé 日本.\nSecond line of the shared message.",
  subject: "Share text report — September",
};

function shareSample(
  signal: AbortSignal,
  onProgress: Notify,
  content?: Pick<ShareOptions, "text" | "subject">,
): Promise<string> {
  return withSampleReports(async (first) => {
    const result = await Sharing.share(first, { ...content, signal, onProgress });

    return `${describeResult(result)}. ${SAMPLE_REMOVED}`;
  });
}

function shareDuplicateNames(
  signal: AbortSignal,
  onProgress: Notify,
  content?: Pick<ShareOptions, "text" | "subject">,
): Promise<string> {
  return withSampleReports(async (first, second) => {
    const result = await Sharing.share([first, second, first], { ...content, signal, onProgress });

    return `${describeResult(result)}. ${SAMPLE_REMOVED}`;
  });
}

function shareCompeting(signal: AbortSignal, onProgress: Notify): Promise<string> {
  return withSampleReports(async (first) => {
    const results = await Promise.allSettled([
      Sharing.share(first, { signal, onProgress }),
      Sharing.share(first, { signal }),
    ]);

    return results.map(describeSettled).join("\n");
  });
}

function describeSettled(result: PromiseSettledResult<ShareResult>): string {
  return result.status === "fulfilled" ? describeResult(result.value) : String(result.reason);
}

const labels = [
  "Share sample",
  "Share duplicate names",
  "Share with text and subject",
  "Share batch with text and subject",
  "Share with subject only",
  "Try competing shares",
  "Choose files to share",
  "Share chosen files",
  "Open chosen file",
  "Try competing open and share",
  "Cancel preparation",
] as const;

const styles = StyleSheet.create({
  section: { marginTop: 34, gap: 12 },
  title: { fontSize: 21, fontWeight: "600", color: colors.text },
  note: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  button: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  disabled: { opacity: 0.45 },
  pressed: { backgroundColor: colors.surfacePressed },
  buttonText: { color: colors.accent, fontSize: 14, fontWeight: "600" },
  log: {
    color: colors.accent,
    backgroundColor: colors.background,
    fontSize: 12,
    lineHeight: 19,
    padding: 12,
    borderRadius: 8,
  },
});

export function SharingScreen(): React.JSX.Element {
  return (
    <Screen route="Sharing" title="Sharing">
      <NavLinks title="QA driver screens" routes={sharingTestRoutes} compact />
      <SharingSection />
    </Screen>
  );
}
