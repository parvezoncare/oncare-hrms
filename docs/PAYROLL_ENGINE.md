# Payroll engine

**Status: design only. Nothing is implemented. Payroll must not be used for real salaries until it has been independently validated by a qualified finance/statutory professional.**

## Principles

1. **Pure calculation core** in `packages/business-rules/payroll`: input = employee snapshot, salary structure, attendance summary, adjustments, rule set; output = line items. No database, no clock, no randomness, so it is exhaustively testable.
2. **Effective-dated statutory rules as data.** EPF rates and wage ceiling, ESI rates and threshold, Professional Tax slabs per state, income-tax slabs/regimes/standard deduction/rebate/cess, gratuity formula, minimum wages. Each rule row has `effectiveFrom`/`effectiveTo`, a source reference and a version. A payroll run pins the rule-set version it used.
3. **Money as integers (paise)** with an explicit rounding policy per component (configurable; documented default). Never floating point.
4. **Immutable finalized runs.** States: DRAFT → PREVIEWED → SUBMITTED → APPROVED (maker-checker, maker ≠ checker) → LOCKED → PAID. After LOCKED, changes are adjustment entries in a later run (arrears) or an off-cycle run.
5. **Idempotent processing.** A run is keyed by (legal entity, period, type); re-running a preview replaces the draft only; processing a locked run is a no-op.
6. **Per legal entity**: registrations, PF/ESI codes and PT state come from the entity and the employee's work centre state at the time.
7. **Access**: salary data only via `employee:read_compensation`; payslips visible to the employee themself.

## Scope to build

Salary structures and components (basic, HRA, special allowance, conveyance, other, variable, incentive, bonus, deductions), CTC ↔ gross ↔ net, LOP and attendance-based proration, overtime, arrears and revisions with retroactive recalculation, EPF, ESI, PT, TDS with regime selection and investment declarations/proofs, gratuity, full-and-final settlement, off-cycle runs, payslip PDF, bank transfer statement, reconciliation report, Form 16 data.

## Test strategy

Table-driven unit tests per component and edge case (mid-month join/exit, LOP beyond days, ceiling boundaries, rounding, regime switch mid-year, revision with arrears, rule-set change effective mid-period), property tests for invariants (net = gross − deductions; totals equal sum of lines), and golden-file comparison against statutory worked examples supplied by the finance reviewer.

## Open questions for finance

Rounding conventions, LOP day basis (calendar vs working days), PF wage definition and restricted-wage option, PT state list, reimbursement treatment, bonus and gratuity policies, TDS projection method, payment file bank format.
