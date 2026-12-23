-- Integrity rules that Prisma's schema language cannot express.

-- 1. At most one current employment row per employee.
CREATE UNIQUE INDEX "Employment_one_current_per_employee"
  ON "Employment" ("employeeId")
  WHERE "effectiveTo" IS NULL;

-- 2. A period cannot end before it starts.
ALTER TABLE "Employment"
  ADD CONSTRAINT "Employment_period_valid"
  CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");

-- 3. A reporting manager cannot be the employee themself.
--    (Cycles across several levels are rejected by the application service.)
ALTER TABLE "Employment"
  ADD CONSTRAINT "Employment_no_self_manager"
  CHECK ("reportingManagerId" IS NULL OR "reportingManagerId" <> "employeeId");

-- 4. Role assignment scope identifiers must match the scope type.
ALTER TABLE "UserRoleAssignment"
  ADD CONSTRAINT "UserRoleAssignment_scope_shape"
  CHECK (
    ("scopeType" = 'CENTRE'       AND "centreId" IS NOT NULL AND "legalEntityId" IS NULL) OR
    ("scopeType" = 'LEGAL_ENTITY' AND "legalEntityId" IS NOT NULL AND "centreId" IS NULL) OR
    ("scopeType" IN ('ORGANIZATION', 'TEAM', 'SELF') AND "centreId" IS NULL AND "legalEntityId" IS NULL)
  );

-- 5. Audit log is append-only: reject UPDATE and DELETE.
--    TRUNCATE is deliberately not blocked here (integration tests reset state); production
--    database roles must not be granted TRUNCATE on this table (docs/SECURITY.md).
CREATE OR REPLACE FUNCTION peopleos_audit_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only (% not permitted)', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_no_update_delete"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION peopleos_audit_log_immutable();
