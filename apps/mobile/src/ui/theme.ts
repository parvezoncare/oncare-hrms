/** Oncare's colours, the same as the web app. */
export const colors = {
  primary: "#7126D9",
  primaryHover: "#5B1DB8",
  primarySoft: "#EFE6FF",
  primaryText: "#FFFFFF",
  navy: "#272F82",
  navyDeep: "#14183F",
  lavender: "#F3EEFF",
  background: "#F7F4FD",
  surface: "#FFFFFF",
  surfaceMuted: "#F1ECFA",
  border: "#ECE6F7",
  borderStrong: "#D9CFEC",
  text: "#1C1A4F",
  muted: "#5F5C84",
  subtle: "#8A84A6",
  danger: "#D92D3A",
  dangerSoft: "#FDECEE",
  success: "#12805A",
  successSoft: "#E1F5EC",
  warning: "#B26A00",
  warningSoft: "#FFF1D6",
  info: "#1D5FBF",
  infoSoft: "#E4EEFC",
} as const;

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

/** The purple-to-navy sweep used on headers and hero blocks, as in the web sidebar. */
export const gradient = { colors: ["#7A2CE6", "#5A22C4", "#272F82"] as const, start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
/** The same sweep for buttons: brighter, so the label stays crisp. */
export const buttonGradient = { colors: ["#8A3DF0", "#6A24D6"] as const, start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
export const dangerGradient = { colors: ["#F0545F", "#D92D3A"] as const, start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };

/** A soft purple-tinted lift for cards. iOS reads the shadow props, Android reads elevation. */
export const shadow = { shadowColor: "#3B1A8F", shadowOpacity: 0.07, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 2 } as const;
/** A stronger lift for things that float above the page (the tab bar, the punch button). */
export const shadowFloat = { shadowColor: "#2A1370", shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 10 } as const;

/** Lexend, the same typeface as the website. The key is the numeric font weight. */
export const FONT_FAMILY: Record<number, string> = {
  300: "Lexend_300Light",
  400: "Lexend_400Regular",
  500: "Lexend_500Medium",
  600: "Lexend_600SemiBold",
  700: "Lexend_700Bold",
  800: "Lexend_800ExtraBold",
};
