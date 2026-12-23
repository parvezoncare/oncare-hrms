# Kredily migration

**Status: planned (Phase 11). Nothing has been imported.** No real employee data is imported without explicit approval.

## Approach

File-based first: Kredily exports (CSV/XLSX) are the input. Direct API access is not assumed; investigate separately.

1. **Upload and parse** (server-side, size and type limits) into a staging table. Nothing touches live tables.
2. **Column mapping** UI with saved mappings per import type (employee master, attendance, leave balances, leave history, salary structures, payslips, documents).
3. **Reference mapping**: Kredily departments, locations and designations to PeopleOS departments, centres and designations. Unmapped values block the import.
4. **Validation and duplicate detection**: field rules from the shared zod schemas; duplicates by employee code, work email and PAN hash. Row-level error report downloadable.
5. **Preview** with counts of creates, updates, skips and errors. Existing employee records are never overwritten without explicit per-record confirmation.
6. **Commit** in a transaction per batch with an import id on every created row.
7. **Reconciliation report**: source row counts and totals vs imported (headcount, leave balance totals, YTD payroll totals).
8. **Rollback**: batches created by an import can be reverted by import id while no downstream records depend on them; otherwise a compensating correction procedure is documented.
9. **Migration history**: who ran what, when, files and checksums, results (audit logged).

Historical attendance, leave and payslips are preserved as read-only imported history. Salary history needed for the current financial year's TDS is imported as opening balances after finance review.
