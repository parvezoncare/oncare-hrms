const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2025-06" becomes "June 2025". */
export function monthLabel(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1] ?? month} ${month.slice(0, 4)}`;
}

/** Rupees with two decimals and Indian digit grouping, always. Payslips never hide paise. */
export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The month before today, as YYYY-MM, which is the usual month to be paying. */
export function previousMonth(): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 1, 1);
  return d.toISOString().slice(0, 7);
}

export function thisMonth(): string {
  return new Date().toISOString().slice(0, 7);
}
