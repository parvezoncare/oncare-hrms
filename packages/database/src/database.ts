import mongoose, { type Connection } from "mongoose";
import { Repo, type Tx } from "./repo";
import * as s from "./schemas";
import type * as T from "./types";

export interface DatabaseOptions {
  uri: string;
  /** Pool size. Defaults to the driver default. */
  maxPoolSize?: number;
}

mongoose.set("strictQuery", false);

/**
 * One MongoDB connection plus a typed repository per collection. Multi-document writes go
 * through `transaction`, which needs a replica set (a single-node one is enough for development).
 */
export class Database {
  private conn: Connection;

  readonly organization: Repo<T.OrganizationRow>;
  readonly legalEntity: Repo<T.LegalEntityRow>;
  readonly centre: Repo<T.CentreRow>;
  readonly department: Repo<T.DepartmentRow>;
  readonly designation: Repo<T.DesignationRow>;
  readonly user: Repo<T.UserRow>;
  readonly role: Repo<T.RoleRow>;
  readonly userRoleAssignment: Repo<T.UserRoleAssignmentRow>;
  readonly session: Repo<T.SessionRow>;
  readonly loginHistory: Repo<T.LoginHistoryRow>;
  readonly passwordResetToken: Repo<T.PasswordResetTokenRow>;
  readonly employee: Repo<T.EmployeeRow>;
  readonly employment: Repo<T.EmploymentRow>;
  readonly auditLog: Repo<T.AuditLogRow>;
  readonly attendanceEvent: Repo<T.AttendanceEventRow>;
  readonly attendanceDay: Repo<T.AttendanceDayRow>;
  readonly holiday: Repo<T.HolidayRow>;
  readonly companyPolicy: Repo<T.CompanyPolicyRow>;
  readonly policyAcknowledgement: Repo<T.PolicyAcknowledgementRow>;
  readonly leaveType: Repo<T.LeaveTypeRow>;
  readonly leaveLedger: Repo<T.LeaveLedgerRow>;
  readonly leaveRequest: Repo<T.LeaveRequestRow>;
  readonly regularization: Repo<T.RegularizationRow>;
  readonly shift: Repo<T.ShiftRow>;
  readonly rosterEntry: Repo<T.RosterEntryRow>;
  readonly documentType: Repo<T.DocumentTypeRow>;
  readonly employeeDocument: Repo<T.EmployeeDocumentRow>;
  readonly bgvRecord: Repo<T.BgvRecordRow>;
  readonly joiningForm: Repo<T.JoiningFormRow>;
  readonly bgvItem: Repo<T.BgvItemRow>;
  readonly customField: Repo<T.CustomFieldRow>;
  readonly approvalPolicy: Repo<T.ApprovalPolicyRow>;
  readonly notification: Repo<T.NotificationRow>;
  readonly separation: Repo<T.SeparationRow>;
  readonly letterTemplate: Repo<T.LetterTemplateRow>;
  readonly expenseCategory: Repo<T.ExpenseCategoryRow>;
  readonly expenseClaim: Repo<T.ExpenseClaimRow>;
  readonly salaryStructure: Repo<T.SalaryStructureRow>;
  readonly payrollRun: Repo<T.PayrollRunRow>;
  readonly payslip: Repo<T.PayslipRow>;
  readonly performanceCycle: Repo<T.PerformanceCycleRow>;
  readonly performanceReview: Repo<T.PerformanceReviewRow>;
  readonly performanceGoal: Repo<T.PerformanceGoalRow>;
  readonly jobOpening: Repo<T.JobOpeningRow>;
  readonly jobApplication: Repo<T.JobApplicationRow>;
  readonly interview: Repo<T.InterviewRow>;
  readonly onboardingTemplate: Repo<T.OnboardingTemplateRow>;
  readonly onboarding: Repo<T.OnboardingRow>;
  readonly asset: Repo<T.AssetRow>;
  readonly ticket: Repo<T.TicketRow>;

  private readonly repos: Repo<{ id: string }>[];

  constructor(private readonly options: DatabaseOptions) {
    this.conn = mongoose.createConnection(options.uri, { maxPoolSize: options.maxPoolSize, autoIndex: false, autoCreate: false });
    const r = <Row extends { id: string }>(name: string, schema: mongoose.Schema) => new Repo<Row>(this.conn.model(name, schema), name);
    this.organization = r("Organization", s.organizationSchema);
    this.legalEntity = r("LegalEntity", s.legalEntitySchema);
    this.centre = r("Centre", s.centreSchema);
    this.department = r("Department", s.departmentSchema);
    this.designation = r("Designation", s.designationSchema);
    this.user = r("User", s.userSchema);
    this.role = r("Role", s.roleSchema);
    this.userRoleAssignment = r("UserRoleAssignment", s.userRoleAssignmentSchema);
    this.session = r("Session", s.sessionSchema);
    this.loginHistory = r("LoginHistory", s.loginHistorySchema);
    this.passwordResetToken = r("PasswordResetToken", s.passwordResetTokenSchema);
    this.employee = r("Employee", s.employeeSchema);
    this.employment = r("Employment", s.employmentSchema);
    this.auditLog = r("AuditLog", s.auditLogSchema);
    this.attendanceEvent = r("AttendanceEvent", s.attendanceEventSchema);
    this.attendanceDay = r("AttendanceDay", s.attendanceDaySchema);
    this.holiday = r("Holiday", s.holidaySchema);
    this.companyPolicy = r("CompanyPolicy", s.companyPolicySchema);
    this.policyAcknowledgement = r("PolicyAcknowledgement", s.policyAcknowledgementSchema);
    this.leaveType = r("LeaveType", s.leaveTypeSchema);
    this.leaveLedger = r("LeaveLedger", s.leaveLedgerSchema);
    this.leaveRequest = r("LeaveRequest", s.leaveRequestSchema);
    this.regularization = r("Regularization", s.regularizationSchema);
    this.shift = r("Shift", s.shiftSchema);
    this.rosterEntry = r("RosterEntry", s.rosterEntrySchema);
    this.documentType = r("DocumentType", s.documentTypeSchema);
    this.employeeDocument = r("EmployeeDocument", s.employeeDocumentSchema);
    this.bgvRecord = r("BgvRecord", s.bgvRecordSchema);
    this.joiningForm = r("JoiningForm", s.joiningFormSchema);
    this.bgvItem = r("BgvItem", s.bgvItemSchema);
    this.customField = r("CustomField", s.customFieldSchema);
    this.approvalPolicy = r("ApprovalPolicy", s.approvalPolicySchema);
    this.notification = r("Notification", s.notificationSchema);
    this.separation = r("Separation", s.separationSchema);
    this.letterTemplate = r("LetterTemplate", s.letterTemplateSchema);
    this.expenseCategory = r("ExpenseCategory", s.expenseCategorySchema);
    this.expenseClaim = r("ExpenseClaim", s.expenseClaimSchema);
    this.salaryStructure = r("SalaryStructure", s.salaryStructureSchema);
    this.payrollRun = r("PayrollRun", s.payrollRunSchema);
    this.payslip = r("Payslip", s.payslipSchema);
    this.performanceCycle = r("PerformanceCycle", s.performanceCycleSchema);
    this.performanceReview = r("PerformanceReview", s.performanceReviewSchema);
    this.performanceGoal = r("PerformanceGoal", s.performanceGoalSchema);
    this.jobOpening = r("JobOpening", s.jobOpeningSchema);
    this.jobApplication = r("JobApplication", s.jobApplicationSchema);
    this.interview = r("Interview", s.interviewSchema);
    this.onboardingTemplate = r("OnboardingTemplate", s.onboardingTemplateSchema);
    this.onboarding = r("Onboarding", s.onboardingSchema);
    this.asset = r("Asset", s.assetSchema);
    this.ticket = r("Ticket", s.ticketSchema);
    this.repos = [
      this.organization, this.legalEntity, this.centre, this.department, this.designation, this.user, this.role,
      this.userRoleAssignment, this.session, this.loginHistory, this.passwordResetToken, this.employee, this.employment, this.auditLog, this.attendanceEvent, this.attendanceDay, this.holiday, this.leaveType, this.leaveLedger, this.leaveRequest, this.regularization, this.shift, this.rosterEntry, this.documentType, this.employeeDocument, this.customField, this.approvalPolicy, this.notification, this.separation, this.letterTemplate, this.expenseCategory, this.expenseClaim, this.salaryStructure, this.payrollRun, this.payslip, this.performanceCycle, this.performanceReview, this.performanceGoal, this.jobOpening, this.jobApplication, this.interview, this.onboardingTemplate, this.onboarding, this.asset, this.ticket, this.companyPolicy, this.policyAcknowledgement, this.bgvRecord, this.bgvItem, this.joiningForm,
    ] as Repo<{ id: string }>[];
  }

  /** Connects and makes sure every collection and index exists (safe to run on every start). */
  async connect(): Promise<this> {
    await this.conn.asPromise();
    for (const repo of this.repos) {
      await repo.model.createCollection().catch((e: { codeName?: string }) => {
        if (e?.codeName !== "NamespaceExists") throw e;
      });
      await repo.model.syncIndexes();
    }
    return this;
  }

  async disconnect(): Promise<void> {
    await this.conn.close();
  }

  /** Cheap liveness check for the readiness probe. */
  async ping(): Promise<void> {
    await this.conn.db!.admin().ping();
  }

  /**
   * Runs `fn` in a transaction: everything it writes with the given `tx` commits together or not
   * at all. The callback may run more than once if MongoDB reports a transient conflict, so keep
   * side effects (emails, network calls) outside it.
   */
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return this.conn.transaction(fn);
  }

  /**
   * Test helper: empties every collection through the driver (bypassing the audit log's
   * append-only guard, which applies to application writes only).
   */
  async resetForTests(): Promise<void> {
    for (const repo of this.repos) await repo.model.collection.deleteMany({});
  }
}

export type { Tx };
