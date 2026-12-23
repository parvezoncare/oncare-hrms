/**
 * PeopleOS design tokens. Light theme is the default. The same values drive the web Tailwind
 * theme (theme.css) and the mobile NativeWind config, so both platforms stay visually aligned.
 */
export const colors = {
  background: "#FAF9FE",
  surface: "#FFFFFF",
  surfaceMuted: "#F1ECFA",
  border: "#E7E0F4",
  borderStrong: "#D6CCE9",
  text: "#1C1A4F",
  textMuted: "#55527A",
  textSubtle: "#7D7697",
  primary: "#7126D9", // Oncare purple
  primaryHover: "#5B1DB8",
  primarySoft: "#EFE6FF",
  success: "#067647",
  successSoft: "#ECFDF3",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
  danger: "#B42318",
  dangerSoft: "#FEF3F2",
  info: "#175CD3",
  infoSoft: "#EFF8FF",
} as const;

export const radii = { sm: 6, md: 8, lg: 12, xl: 16 } as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32 } as const;

export const typography = {
  fontFamily: "Lexend, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  size: { xs: 12, sm: 13, base: 14, lg: 16, xl: 20, "2xl": 24 },
} as const;

export type ColorToken = keyof typeof colors;
