"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import type { ImportResultDto } from "@peopleos/shared-types";
import { PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const NOTES = [
  "To add people: first name, last name, centre, department and post. Gender, date of birth, mobile and date of joining can wait; those people show as Profile incomplete.",
  "To complete people already in the system, import a file with the same employee code. Only filled-in cells are written; blank cells never erase anything.",
  "A CSV exported from Frappe HR can be imported as it is. Its branches and departments are matched to Oncare's; Insurance, Medical Directorate and employees with status Left are left out.",
  "Dates can be 2025-04-01 or 01/04/2025. Centre, department and post accept the code or the exact name from Organization.",
  "Leave employeeCode blank to get the next number (ONC001, ONC002 …), or fill it to keep an existing code from the old system.",
  "reportingManagerCode is the manager's employee code. The manager must already exist or appear earlier in the file.",
  "PAN, Aadhaar and bank details are optional here, are checked, and are stored encrypted.",
];

/** Saves text as a file in the browser. */
function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ImportEmployeesPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<ImportResultDto | null>(null);

  const template = useMutation({
    mutationFn: () => api.employees.importTemplate(),
    onSuccess: (t) => download(t.filename, t.csv),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const run = useMutation({
    mutationFn: (v: { csv: string; dryRun: boolean }) => api.employees.importCsv(v.csv, v.dryRun),
    onSuccess: (r) => {
      setResult(r);
      if (!r.dryRun) {
        toast.success(r.updated ? `${r.imported} added, ${r.updated} completed` : `${r.imported} employee${r.imported === 1 ? "" : "s"} imported`);
        void qc.invalidateQueries({ queryKey: ["employees"] });
        void qc.invalidateQueries({ queryKey: ["setup-summary"] });
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!can("employee:create")) {
    return <PageHeader title="Import employees" description="You do not have permission to add employees." />;
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setResult(null);
    setFileName(file.name);
    const text = await file.text();
    setCsv(text);
    run.mutate({ csv: text, dryRun: true });
  }

  const problems = result?.rows.filter((r) => r.status === "ERROR") ?? [];
  const done = result && !result.dryRun;
  const toComplete = result?.rows.filter((r) => r.action === "UPDATE" && r.status === "VALID").length ?? 0;
  const notes = result?.rows.filter((r) => r.status !== "ERROR" && r.warnings.length > 0) ?? [];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Import employees"
        description="Add many people at once from a spreadsheet saved as CSV. Every row is checked first, and nothing is saved until you confirm."
        actions={
          <Button asChild variant="secondary">
            <Link href="/employees">Back to employees</Link>
          </Button>
        }
      />

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>1. Get the template</CardTitle>
          <CardDescription>It lists every column and has example rows that use your real centres, departments and posts.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="secondary" onClick={() => template.mutate()} loading={template.isPending}>
            <Download /> Download template (CSV)
          </Button>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            {NOTES.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>2. Choose your file</CardTitle>
          <CardDescription>In Excel use Save As, CSV (Comma delimited). Up to 2,000 employees per file.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" aria-label="Employee CSV file" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button onClick={() => input.current?.click()} loading={run.isPending && run.variables?.dryRun}>
            <Upload /> {fileName ? "Choose another file" : "Choose CSV file"}
          </Button>
          {fileName && (
            <span className="inline-flex items-center gap-2 text-[13px] text-muted">
              <FileSpreadsheet className="size-4" aria-hidden /> {fileName}
            </span>
          )}
        </CardContent>
      </Card>

      {result && (
        <Card>
          <CardHeader>
            <CardTitle>{done ? "3. Import finished" : "3. Check the result"}</CardTitle>
            <CardDescription>
              {done
                ? result.updated || result.unchanged || result.skipped
                  ? `${result.imported} added, ${result.updated} completed, ${result.unchanged} already up to date, ${result.skipped} left out on purpose${result.failed ? `, ${result.failed} failed` : ""}.`
                  : `${result.imported} of ${result.total} rows were saved${result.failed ? `, ${result.failed} were skipped` : ""}.`
                : `${result.valid} of ${result.total} rows are ready${result.failed ? `, ${result.failed} need fixing` : ""}.${result.skipped ? ` ${result.skipped} will be left out on purpose.` : ""}${toComplete ? ` ${toComplete} are people already in the system; only their filled-in cells are written.` : ""}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{result.total} rows</Badge>
              <Badge tone="success">
                <CheckCircle2 className="size-3" aria-hidden /> {done ? result.imported : result.valid} {done ? "saved" : "ready"}
              </Badge>
              {result.failed > 0 && (
                <Badge tone="danger">
                  <TriangleAlert className="size-3" aria-hidden /> {result.failed} {done ? "skipped" : "with problems"}
                </Badge>
              )}
              {done && result.updated > 0 && <Badge tone="info">{result.updated} completed</Badge>}
              {result.skipped > 0 && <Badge tone="neutral">{result.skipped} left out on purpose</Badge>}
              {result.unknownColumns.length > 0 && <Badge tone="warning">Ignored columns: {result.unknownColumns.join(", ")}</Badge>}
            </div>

            {notes.length > 0 && (
              <details className="rounded-lg border border-border px-3 py-2 text-[13px]">
                <summary className="cursor-pointer font-medium">Notes ({notes.length})</summary>
                <ul className="mt-2 space-y-0.5 text-muted">
                  {notes.slice(0, 200).map((r) => (
                    <li key={r.line}>
                      Line {r.line}
                      {r.name ? `, ${r.name}` : ""}: {r.warnings.join("; ")}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {problems.length > 0 && (
              <div className="rounded-lg border border-border">
                <Table>
                  <THead>
                    <TR>
                      <TH className="w-16">Line</TH>
                      <TH>Employee</TH>
                      <TH>What to fix</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {problems.map((r) => (
                      <TR key={r.line}>
                        <TD className="tabular-nums text-muted">{r.line}</TD>
                        <TD>{r.name || "—"}</TD>
                        <TD>
                          <ul className="space-y-0.5">
                            {r.errors.map((e, i) => (
                              <li key={i}>
                                {e.column && <span className="font-medium">{e.column}: </span>}
                                <span className="text-danger">{e.message}</span>
                              </li>
                            ))}
                          </ul>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}

            {!done && (
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={result.valid === 0} loading={run.isPending && run.variables?.dryRun === false} onClick={() => run.mutate({ csv, dryRun: false })}>
                  Import {result.valid} employee{result.valid === 1 ? "" : "s"}
                </Button>
                {result.failed > 0 && <p className="text-[13px] text-muted">Rows with problems are skipped. Fix them in the file and import it again if you want them too.</p>}
              </div>
            )}
            {done && (
              <Button asChild>
                <Link href="/employees">See the employees</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
