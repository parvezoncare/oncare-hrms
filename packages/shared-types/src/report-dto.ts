export interface ReportInfoDto {
  key: string;
  title: string;
  description: string;
  /** Which filters the report uses. */
  filters: ("range" | "centre")[];
}

export interface ReportColumnDto {
  key: string;
  label: string;
  /** Numbers are right-aligned and totalled by the report itself. */
  type: "text" | "number" | "money" | "percent" | "date";
}

export type ReportCell = string | number | null;

export interface ReportDto {
  key: string;
  title: string;
  description: string;
  generatedAt: string;
  /** The period and centre the figures cover, in words. */
  scope: string;
  columns: ReportColumnDto[];
  rows: Record<string, ReportCell>[];
  /** A final row of totals, when adding the rows up makes sense. */
  totals: Record<string, ReportCell> | null;
  notes: string[];
}
