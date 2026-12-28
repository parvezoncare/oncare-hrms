/** Oncare's colours, the same as the web app. */
export const colors = {
  primary: "#7126D9",
  primaryHover: "#5B1DB8",
  primarySoft: "#EFE6FF",
  primaryText: "#FFFFFF",
  navy: "#272F82",
  navyDeep: "#14183F",
  lavender: "#F3EEFF",
  background: "#FAF8FE",
  surface: "#FFFFFF",
  surfaceMuted: "#F1ECFA",
  border: "#E7E0F4",
  borderStrong: "#D6CCE9",
  text: "#1C1A4F",
  muted: "#55527A",
  subtle: "#7D7697",
  danger: "#C62828",
  dangerSoft: "#FDECEC",
  success: "#1B7F4B",
  successSoft: "#E3F5EB",
  warning: "#9A5B00",
  warningSoft: "#FFF2D9",
  info: "#1D5FBF",
  infoSoft: "#E4EEFC",
} as const;

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
/** The purple-to-navy sweep used on headers and hero blocks, as in the web sidebar. */
export const gradient = { colors: ["#7126D9", "#4A25B8", "#272F82"] as const, start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
/** A soft purple-tinted lift for cards. iOS reads the shadow props, Android reads elevation. */
export const shadow = { shadowColor: "#4B1FA8", shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 } as const;