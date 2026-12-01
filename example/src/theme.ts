import { Platform, StyleSheet } from "react-native";

export const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

export const colors = {
  background: "#101713",
  surface: "#18211B",
  surfacePressed: "#243126",
  border: "#303D32",
  borderStrong: "#354333",
  text: "#F3F6F0",
  muted: "#A8B9AC",
  faint: "#6E7C71",
  accent: "#C4F58A",
  error: "#FFB7A5",
} as const;

/** Styles shared by every screen: page chrome, headers, result cards and buttons. */
export const theme = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 24, paddingBottom: 40, maxWidth: 680, width: "100%", alignSelf: "center" },
  sectionHeader: {
    marginTop: 34,
    marginBottom: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 12,
    flexWrap: "wrap",
  },
  screenTitle: { fontSize: 28, fontWeight: "600", letterSpacing: -0.8, color: colors.text },
  sectionTitle: { fontSize: 21, fontWeight: "600", letterSpacing: -0.4, color: colors.text },
  sectionMeta: { fontFamily: mono, fontSize: 11, color: colors.muted },
  note: { color: colors.muted, fontSize: 12, lineHeight: 19, marginBottom: 12 },
  directoryList: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  directory: { padding: 20, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  directoryHeading: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  directoryNumber: { fontFamily: mono, fontSize: 11, color: colors.muted },
  directoryTitle: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.text },
  directoryDetail: { fontSize: 12, lineHeight: 19, color: colors.muted },
  path: {
    fontFamily: mono,
    fontSize: 11,
    lineHeight: 18,
    color: colors.accent,
    backgroundColor: colors.background,
    borderRadius: 8,
    padding: 12,
  },
  error: { color: colors.error },
  buttonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 16 },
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
  buttonPressed: { backgroundColor: colors.surfacePressed },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: colors.accent, fontSize: 14, fontWeight: "600" },
});
