export const colors = {
  background: "#F6F8FC",
  surface: "#FFFFFF",
  surfaceMuted: "#EEF3FA",
  text: "#0F172A",
  textMuted: "#475569",
  primary: "#2563EB",
  primaryPressed: "#1D4ED8",
  primarySoft: "#E8F0FF",
  primaryBorder: "#B9CEF8",
  onPrimary: "#FFFFFF",
  fieldFocused: "#FBFDFF",
  controlBorder: "#8999AF",
  successSoft: "#EAF7EF",
  warningSoft: "#FFF7E5",
  dangerSoft: "#FDEDEC",
  accent: "#0EA5E9",
  border: "#D9E2F0",
  success: "#15803D",
  warning: "#A16207",
  danger: "#B42318",
  info: "#2563EB",
  overlay: "rgba(15, 23, 42, 0.46)",
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;
export const typography = {
  size: { caption: 12, body: 15, bodyLarge: 17, title: 24, display: 31 },
  lineHeight: { caption: 19, body: 24, bodyLarge: 27, title: 34, display: 42 },
  weight: { regular: "400", medium: "500", semibold: "600", bold: "700" },
} as const;
export const touchTarget = 50;

// Shared mobile/web surface, control and layout metrics. Existing semantic
// status colors remain stable (do not change booking status meanings).
export const layout = { contentMaxWidth: 720, compactWidth: 360, wideWidth: 600, pagePadding: 16, compactPadding: 12, widePadding: 24, sectionGap: 16, cardPadding: 16, cardGap: 12, bottomPadding: 24, headerMinHeight: 68, navMinHeight: 68 } as const;
export const elevation = {
  card: { shadowColor: colors.text, shadowOpacity: 0.045, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  action: { shadowColor: colors.primary, shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
} as const;
