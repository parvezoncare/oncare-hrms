/** "23 Dec 2026, 4:05 pm IST": emails always state the time in India Standard Time. */
export function formatIst(d: Date): string {
  return `${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(d)} IST`;
}
