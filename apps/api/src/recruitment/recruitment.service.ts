import { Inject, Injectable } from "@nestjs/common";
import { hasPermission } from "@peopleos/business-rules";
import type { ApplicationStage, EmployeeRow, InterviewRow, JobApplicationRow, JobOpeningRow } from "@peopleos/database";
import { contains } from "@peopleos/database";
import type { CandidateCardDto, CandidateDto, InterviewDto, JobOpeningDto, JobPipelineDto, MyInterviewDto, PersonOptionDto } from "@peopleos/shared-types";
import { employeeImportRowSchema, type CandidateInput, type CandidateMove, type HireInput, type InterviewFeedbackInput, type InterviewInput, type JobOpeningInput, type JobRequestDecisionInput, type JobRequestInput, type OfferInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";
import { StorageService } from "../storage/storage.service";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const OPEN_STAGES: ApplicationStage[] = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER"];
const ACTIVE_EMPLOYEE = ["ACTIVE", "ON_NOTICE"];
const rupees = (paise: number | null) => (paise === null ? null : paise / 100);
const toPaise = (rs: number | null) => (rs === null ? null : Math.round(rs * 100));
const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;

/** A resume is a PDF or a Word (.docx) file, recognised by the file's own first bytes. */
function sniffResume(b: Buffer): { mime: string; ext: string } | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  return null;
}

/**
 * Recruitment: job openings, candidates moving through stages, interviews with feedback, an offer,
 * and finally hiring, which creates the employee record. Recruiters see everything; an interviewer
 * sees only the candidates they are asked to interview, without pay details, and sees colleagues'
 * feedback only after giving their own.
 */
@Injectable()
export class RecruitmentService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly employees: EmployeesService,
  ) {}

  private assertManage(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "recruitment:manage");
  }
  private canRead(auth: AuthContext) {
    return hasPermission(auth.grants, "recruitment:read") || hasPermission(auth.grants, "recruitment:manage");
  }
  private canManage(auth: AuthContext) {
    return hasPermission(auth.grants, "recruitment:manage");
  }
  private assertRead(auth: AuthContext) {
    if (!this.canRead(auth)) throw AppError.forbidden();
  }

  // ------------------------------------------------------------------------ jobs
  private async jobDtos(rows: JobOpeningRow[], showCtc = false): Promise<JobOpeningDto[]> {
    if (!rows.length) return [];
    const ids = (f: (r: JobOpeningRow) => string | null) => [...new Set(rows.map(f).filter((x): x is string => !!x))];
    const [centres, departments, designations, managers, apps] = await Promise.all([
      this.db.centre.findMany({ where: { id: { $in: ids((r) => r.centreId) } } }),
      this.db.department.findMany({ where: { id: { $in: ids((r) => r.departmentId) } } }),
      this.db.designation.findMany({ where: { id: { $in: ids((r) => r.designationId) } } }),
      this.db.employee.findMany({ where: { id: { $in: ids((r) => r.hiringManagerId) } } }),
      this.db.jobApplication.findMany({ where: { jobId: { $in: rows.map((r) => r.id) } } }),
    ]);
    const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
    const c = byId(centres);
    const d = byId(departments);
    const g = byId(designations);
    const m = byId(managers);
    const requesters = byId(await this.db.user.findMany({ where: { id: { $in: ids((r) => r.requestedById ?? null) } } }));
    return rows.map((r) => {
      const mine = apps.filter((a) => a.jobId === r.id);
      const centre = r.centreId ? c.get(r.centreId) : null;
      const dept = r.departmentId ? d.get(r.departmentId) : null;
      const post = r.designationId ? g.get(r.designationId) : null;
      const boss = r.hiringManagerId ? m.get(r.hiringManagerId) : null;
      return {
        id: r.id,
        title: r.title,
        centre: centre ? { id: centre.id, name: centre.name } : null,
        department: dept ? { id: dept.id, name: dept.name } : null,
        designation: post ? { id: post.id, name: post.name } : null,
        employmentType: r.employmentType,
        openings: r.openings,
        description: r.description,
        requirements: r.requirements,
        hiringManager: boss ? { id: boss.id, name: fullName(boss) } : null,
        ctcMin: showCtc ? rupees(r.ctcMinPaise ?? null) : null,
        ctcMax: showCtc ? rupees(r.ctcMaxPaise ?? null) : null,
        request: r.requestedById ? { requestedBy: requesters.get(r.requestedById)?.displayName ?? null, hrApproved: !!r.hrApprovedById, finalApproved: !!r.finalApprovedById, note: r.decisionNote ?? null, type: r.requestType ?? null, neededBy: r.neededBy ?? null, justification: r.justification ?? null, experience: r.experience ?? null } : null,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        closedAt: r.closedAt?.toISOString() ?? null,
        counts: { total: mine.length, active: mine.filter((a) => OPEN_STAGES.includes(a.stage)).length, hired: mine.filter((a) => a.stage === "HIRED").length },
      };
    });
  }

  private async checkRefs(auth: AuthContext, input: JobOpeningInput) {
    const org = auth.organizationId;
    if (input.centreId && !(await this.db.centre.findFirst({ where: { id: input.centreId, organizationId: org } }))) throw AppError.badRequest("CENTRE_NOT_FOUND", "That centre does not exist.");
    if (input.departmentId && !(await this.db.department.findFirst({ where: { id: input.departmentId, organizationId: org } }))) throw AppError.badRequest("DEPARTMENT_NOT_FOUND", "That department does not exist.");
    if (input.designationId && !(await this.db.designation.findFirst({ where: { id: input.designationId, organizationId: org } }))) throw AppError.badRequest("DESIGNATION_NOT_FOUND", "That post does not exist.");
    if (input.ctcMin !== null && input.ctcMax !== null && input.ctcMax < input.ctcMin) throw AppError.badRequest("CTC_RANGE", "The highest pay cannot be less than the lowest.");
    if (input.hiringManagerId && !(await this.db.employee.findFirst({ where: { id: input.hiringManagerId, organizationId: org, deletedAt: null, status: { $in: ACTIVE_EMPLOYEE } } }))) throw AppError.badRequest("MANAGER_NOT_FOUND", "The hiring manager must be an active employee.");
  }

  async listJobs(auth: AuthContext, q: { page: number; pageSize: number; status?: string; search?: string }) {
    this.assertRead(auth);
    // Hiring requests that are still waiting or were turned down are not openings yet: they have their own list.
    const where: Record<string, unknown> = { organizationId: auth.organizationId, status: q.status ? q.status : { $nin: ["PENDING_APPROVAL", "REJECTED"] }, ...(q.search ? { title: contains(q.search) } : {}) };
    const [total, rows] = await Promise.all([this.db.jobOpening.count({ where }), this.db.jobOpening.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.jobDtos(rows, this.canManage(auth)), total, q);
  }

  async createJob(auth: AuthContext, input: JobOpeningInput, meta: RequestMeta): Promise<JobOpeningDto> {
    this.assertManage(auth);
    await this.checkRefs(auth, input);
    const { ctcMin, ctcMax, ...fields } = input;
    const row = await this.db.jobOpening.create({ data: { organizationId: auth.organizationId, ...fields, ctcMinPaise: toPaise(ctcMin), ctcMaxPaise: toPaise(ctcMax), status: "OPEN", createdById: auth.userId } });
    await this.audit.record({ action: "recruitment.job_create", entityType: "JobOpening", entityId: row.id, actor: auth, changes: { title: input.title, openings: input.openings }, meta });
    return (await this.jobDtos([row], true))[0]!;
  }

  private async jobOrThrow(auth: AuthContext, id: string): Promise<JobOpeningRow> {
    const job = await this.db.jobOpening.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!job) throw AppError.notFound("Job opening");
    return job;
  }

  async updateJob(auth: AuthContext, id: string, input: JobOpeningInput, meta: RequestMeta): Promise<JobOpeningDto> {
    this.assertManage(auth);
    await this.jobOrThrow(auth, id);
    await this.checkRefs(auth, input);
    const { ctcMin, ctcMax, ...fields } = input;
    const row = await this.db.jobOpening.update({ where: { id }, data: { ...fields, ctcMinPaise: toPaise(ctcMin), ctcMaxPaise: toPaise(ctcMax) } });
    await this.audit.record({ action: "recruitment.job_update", entityType: "JobOpening", entityId: id, actor: auth, changes: { title: input.title }, meta });
    return (await this.jobDtos([row], true))[0]!;
  }

  async setJobStatus(auth: AuthContext, id: string, status: "OPEN" | "ON_HOLD" | "CLOSED", meta: RequestMeta): Promise<JobOpeningDto> {
    this.assertManage(auth);
    const job = await this.jobOrThrow(auth, id);
    if (job.status === "PENDING_APPROVAL" || job.status === "REJECTED") throw AppError.conflict("NOT_AN_OPENING_YET", "This hiring request has not been approved, so it is not an opening yet.");
    if (job.status === status) return (await this.jobDtos([job], true))[0]!;
    const row = await this.db.jobOpening.update({ where: { id }, data: { status, closedAt: status === "CLOSED" ? new Date() : null } });
    await this.audit.record({ action: "recruitment.job_status", entityType: "JobOpening", entityId: id, actor: auth, changes: { from: job.status, to: status }, meta });
    return (await this.jobDtos([row], true))[0]!;
  }

  async pipeline(auth: AuthContext, id: string): Promise<JobPipelineDto> {
    this.assertRead(auth);
    const job = await this.jobOrThrow(auth, id);
    const apps = await this.db.jobApplication.findMany({ where: { jobId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    return { job: (await this.jobDtos([job], this.canManage(auth)))[0]!, candidates: await this.cards(apps) };
  }

  // -------------------------------------------------------------- hiring requests
  /** Active users who hold a permission through any of their roles. */
  private async usersWith(organizationId: string, permission: string): Promise<string[]> {
    const roles = await this.db.role.findMany({ where: { organizationId, permissions: permission } });
    if (!roles.length) return [];
    const assigns = await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) } } });
    const users = await this.db.user.findMany({ where: { id: { $in: [...new Set(assigns.map((a) => a.userId))] }, status: "ACTIVE" } });
    return users.map((u) => u.id);
  }

  /** A manager is anyone with at least one active person reporting to them (or HR, who hold the permission). */
  private async canRequest(auth: AuthContext): Promise<boolean> {
    if (hasPermission(auth.grants, "recruitment:request")) return true;
    if (!auth.employeeId) return false;
    const mine = await this.db.employment.findMany({ where: { reportingManagerId: auth.employeeId, effectiveTo: null }, take: 50 });
    if (!mine.length) return false;
    return (await this.db.employee.count({ where: { id: { $in: mine.map((m) => m.employeeId) }, deletedAt: null, status: { $in: ACTIVE_EMPLOYEE } } })) > 0;
  }

  private canDecideRequests(auth: AuthContext) {
    return hasPermission(auth.grants, "recruitment:approve") || hasPermission(auth.grants, "recruitment:approve_final");
  }

  /** A manager asks for a hire under them. It needs HR's approval and then the Super Admin's. */
  async createRequest(auth: AuthContext, input: JobRequestInput, meta: RequestMeta): Promise<JobOpeningDto> {
    if (!(await this.canRequest(auth))) throw AppError.forbidden("NOT_A_MANAGER", "Only people who have someone reporting to them can ask for a hire.");
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your sign-in is not linked to an employee record.");
    const full: JobOpeningInput = { title: input.title, centreId: input.centreId, departmentId: input.departmentId, designationId: input.designationId, employmentType: input.employmentType, openings: input.openings, description: input.description, requirements: input.requirements, hiringManagerId: auth.employeeId, ctcMin: null, ctcMax: null };
    await this.checkRefs(auth, full);
    const row = await this.db.jobOpening.create({ data: { organizationId: auth.organizationId, ...input, hiringManagerId: auth.employeeId, status: "PENDING_APPROVAL", createdById: auth.userId, requestedById: auth.userId } });
    await this.audit.record({ action: "recruitment.request_create", entityType: "JobOpening", entityId: row.id, actor: auth, changes: { title: input.title, openings: input.openings }, meta });
    const approvers = (await this.usersWith(auth.organizationId, "recruitment:approve")).filter((u) => u !== auth.userId);
    await this.notifications.notify(approvers, { organizationId: auth.organizationId, kind: "recruitment.request", title: `${auth.displayName} asked for a hire: ${input.title}`, body: `${input.openings} opening${input.openings === 1 ? "" : "s"}. It needs HR approval, then the Super Admin's.`, link: "/recruitment/requests" });
    return (await this.jobDtos([row], false))[0]!;
  }

  /** Approvers see every waiting or turned-down request; a manager sees only their own. */
  async listRequests(auth: AuthContext): Promise<{ items: JobOpeningDto[]; canDecide: boolean }> {
    const decide = this.canDecideRequests(auth) || this.canManage(auth);
    if (!decide && !(await this.canRequest(auth))) throw AppError.forbidden();
    const where = decide
      ? { organizationId: auth.organizationId, requestedById: { $ne: null }, status: { $in: ["PENDING_APPROVAL", "REJECTED"] } }
      : { organizationId: auth.organizationId, requestedById: auth.userId };
    const rows = await this.db.jobOpening.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 });
    return { items: await this.jobDtos(rows, this.canManage(auth)), canDecide: this.canDecideRequests(auth) };
  }

  async decideRequest(auth: AuthContext, id: string, input: JobRequestDecisionInput, meta: RequestMeta): Promise<JobOpeningDto> {
    if (!this.canDecideRequests(auth)) throw AppError.forbidden();
    const job = await this.jobOrThrow(auth, id);
    if (!job.requestedById || job.status !== "PENDING_APPROVAL") throw AppError.conflict("NOT_PENDING", "This request is not waiting for a decision.");
    if (job.requestedById === auth.userId) throw AppError.forbidden("OWN_REQUEST", "You cannot decide a request you made yourself.");
    const requester = [job.requestedById];

    if (input.decision === "REJECT") {
      const row = await this.db.jobOpening.update({ where: { id }, data: { status: "REJECTED", decisionNote: input.note } });
      await this.audit.record({ action: "recruitment.request_reject", entityType: "JobOpening", entityId: id, actor: auth, changes: { note: input.note }, meta });
      await this.notifications.notify(requester, { organizationId: auth.organizationId, kind: "recruitment.request_decided", title: `Your hiring request was turned down: ${job.title}`, body: input.note ?? "", link: "/recruitment/requests" });
      return (await this.jobDtos([row], this.canManage(auth)))[0]!;
    }

    if (!job.hrApprovedById) {
      if (!hasPermission(auth.grants, "recruitment:approve")) throw AppError.forbidden("HR_APPROVAL_FIRST", "HR has to approve this first.");
      const row = await this.db.jobOpening.update({ where: { id }, data: { hrApprovedById: auth.userId, hrApprovedAt: new Date() } });
      await this.audit.record({ action: "recruitment.request_hr_approve", entityType: "JobOpening", entityId: id, actor: auth, changes: {}, meta });
      const finals = (await this.usersWith(auth.organizationId, "recruitment:approve_final")).filter((u) => u !== auth.userId);
      await this.notifications.notify(finals, { organizationId: auth.organizationId, kind: "recruitment.request", title: `Hiring request waiting for you: ${job.title}`, body: "HR has approved it. It needs the Super Admin's approval to open.", link: "/recruitment/requests" });
      return (await this.jobDtos([row], this.canManage(auth)))[0]!;
    }

    if (!hasPermission(auth.grants, "recruitment:approve_final")) throw AppError.forbidden("SUPER_ADMIN_APPROVAL", "Only a Super Admin can give the final approval.");
    if (job.hrApprovedById === auth.userId) throw AppError.conflict("SAME_APPROVER", "A different person has to give the final approval.");
    const row = await this.db.jobOpening.update({ where: { id }, data: { finalApprovedById: auth.userId, finalApprovedAt: new Date(), status: "OPEN" } });
    await this.audit.record({ action: "recruitment.request_final_approve", entityType: "JobOpening", entityId: id, actor: auth, changes: {}, meta });
    await this.notifications.notify(requester, { organizationId: auth.organizationId, kind: "recruitment.request_decided", title: `Your hiring request was approved: ${job.title}`, body: "It is now an open position and recruiters can add candidates.", link: "/recruitment/requests" });
    return (await this.jobDtos([row], this.canManage(auth)))[0]!;
  }

  // ------------------------------------------------------------------- candidates
  private async cards(apps: JobApplicationRow[]): Promise<CandidateCardDto[]> {
    if (!apps.length) return [];
    const interviews = await this.db.interview.findMany({ where: { applicationId: { $in: apps.map((a) => a.id) }, status: { $ne: "CANCELLED" } } });
    return apps.map((a) => {
      const mine = interviews.filter((i) => i.applicationId === a.id);
      const ratings = mine.flatMap((i) => i.feedback.map((f) => f.rating));
      return {
        id: a.id,
        jobId: a.jobId,
        name: fullName(a),
        email: a.email,
        currentCompany: a.currentCompany,
        experienceYears: a.experienceYears,
        stage: a.stage,
        source: a.source,
        appliedAt: a.createdAt.toISOString(),
        interviews: mine.length,
        averageRating: ratings.length ? Math.round((ratings.reduce((t, r) => t + r, 0) / ratings.length) * 10) / 10 : null,
      };
    });
  }

  async searchCandidates(auth: AuthContext, q: { page: number; pageSize: number; search?: string; stage?: string; jobId?: string }) {
    this.assertRead(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, ...(q.stage ? { stage: q.stage } : {}), ...(q.jobId ? { jobId: q.jobId } : {}) };
    if (q.search) where.$or = [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { email: contains(q.search) }];
    const [total, rows] = await Promise.all([this.db.jobApplication.count({ where }), this.db.jobApplication.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.cards(rows), total, q);
  }

  async addCandidate(auth: AuthContext, jobId: string, input: CandidateInput, file: Express.Multer.File | undefined, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const job = await this.jobOrThrow(auth, jobId);
    if (job.status === "PENDING_APPROVAL" || job.status === "REJECTED") throw AppError.conflict("JOB_NOT_APPROVED", "This hiring request is not approved yet.");
    if (job.status === "CLOSED") throw AppError.conflict("JOB_CLOSED", "This opening is closed. Open it again to add candidates.");
    const email = input.email.toLowerCase();
    if (await this.db.jobApplication.findFirst({ where: { jobId, email } })) throw AppError.conflict("ALREADY_APPLIED", "This person is already a candidate for this opening.");
    let resume: { mime: string; ext: string } | null = null;
    if (file) {
      resume = sniffResume(file.buffer);
      if (!resume) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "The resume must be a PDF or a Word (.docx) file.");
    }
    const resumeKey = resume && file ? await this.storage.put("resumes", resume.ext, file.buffer) : null;
    let row: JobApplicationRow;
    try {
      row = await this.db.transaction(async (tx) => {
        const created = await this.db.jobApplication.create({
          data: {
            organizationId: auth.organizationId,
            jobId,
            firstName: input.firstName,
            lastName: input.lastName,
            email,
            mobile: input.mobile,
            source: input.source,
            currentCompany: input.currentCompany ?? null,
            experienceYears: input.experienceYears,
            currentCtcPaise: toPaise(input.currentCtc),
            expectedCtcPaise: toPaise(input.expectedCtc),
            resumeKey,
            resumeMime: resume?.mime ?? null,
            resumeName: file ? file.originalname.replace(/[^\x20-\x7e]/g, "_").slice(0, 120) : null,
            stage: "APPLIED",
            stageHistory: [{ stage: "APPLIED", at: new Date(), byName: auth.displayName, note: null }],
            createdById: auth.userId,
          },
          tx,
        });
        await this.audit.record({ action: "recruitment.candidate_add", entityType: "JobApplication", entityId: created.id, actor: auth, changes: { job: job.title, source: input.source }, meta }, tx);
        return created;
      });
    } catch (e) {
      if (resumeKey) await this.storage.remove(resumeKey).catch(() => undefined);
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("ALREADY_APPLIED", "This person is already a candidate for this opening.");
      throw e;
    }
    return this.candidate(auth, row.id);
  }

  private async appOrThrow(auth: AuthContext, id: string): Promise<JobApplicationRow> {
    const a = await this.db.jobApplication.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!a) throw AppError.notFound("Candidate");
    return a;
  }

  /** Recruiters, or an interviewer on one of this candidate's interviews. Anyone else gets a 404. */
  private async viewer(auth: AuthContext, a: JobApplicationRow) {
    const manage = this.canManage(auth);
    const read = this.canRead(auth);
    const interviewer = !!auth.employeeId && !!(await this.db.interview.findFirst({ where: { applicationId: a.id, interviewerIds: auth.employeeId } }));
    if (!read && !interviewer) throw AppError.notFound("Candidate");
    return { manage, read, interviewer };
  }

  async candidate(auth: AuthContext, id: string): Promise<CandidateDto> {
    const a = await this.appOrThrow(auth, id);
    const v = await this.viewer(auth, a);
    const job = await this.db.jobOpening.findByIdOrThrow(a.jobId);
    const interviews = await this.db.interview.findMany({ where: { applicationId: id }, orderBy: [{ scheduledAt: "asc" }] });
    // Interviewers who cannot read all candidates see only the rounds they are in.
    const visible = v.read ? interviews : interviews.filter((i) => auth.employeeId && i.interviewerIds.includes(auth.employeeId));
    const hired = a.hiredEmployeeId ? await this.db.employee.findById(a.hiredEmployeeId) : null;
    return {
      id: a.id,
      job: { id: job.id, title: job.title, status: job.status, openings: job.openings },
      firstName: a.firstName,
      lastName: a.lastName,
      name: fullName(a),
      email: a.email,
      mobile: a.mobile,
      source: a.source,
      currentCompany: a.currentCompany,
      experienceYears: a.experienceYears,
      currentCtc: v.read ? rupees(a.currentCtcPaise) : null,
      expectedCtc: v.read ? rupees(a.expectedCtcPaise) : null,
      hasResume: !!a.resumeKey,
      resumeName: a.resumeName,
      stage: a.stage,
      stageHistory: v.read ? a.stageHistory.map((h) => ({ stage: h.stage, at: h.at.toISOString(), by: h.byName, note: h.note })) : [],
      rejectionReason: v.read ? a.rejectionReason : null,
      offer: v.read && a.offerCtcPaise !== null && a.offerJoiningDate ? { ctc: a.offerCtcPaise / 100, joiningDate: a.offerJoiningDate, extendedAt: a.offerExtendedAt?.toISOString() ?? null, response: a.offerResponse } : null,
      hiredEmployee: hired ? { id: hired.id, employeeCode: hired.employeeCode, name: fullName(hired) } : null,
      interviews: await this.interviewDtos(auth, visible),
      appliedAt: a.createdAt.toISOString(),
      can: { manage: v.manage, seeMoney: v.read },
    };
  }

  async resume(auth: AuthContext, id: string) {
    const a = await this.appOrThrow(auth, id);
    await this.viewer(auth, a);
    if (!a.resumeKey || !a.resumeMime) throw AppError.notFound("Resume");
    return { bytes: await this.storage.get(a.resumeKey), mime: a.resumeMime, name: a.resumeName ?? "resume" };
  }

  private history(a: JobApplicationRow, stage: ApplicationStage, by: string, note: string | null) {
    return [...a.stageHistory, { stage, at: new Date(), byName: by, note }];
  }

  async move(auth: AuthContext, id: string, input: CandidateMove, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const a = await this.appOrThrow(auth, id);
    if (a.stage === "HIRED") throw AppError.conflict("ALREADY_HIRED", "This person has been hired.");
    if (a.stage === input.stage) throw AppError.conflict("SAME_STAGE", "The candidate is already at this stage.");
    if (input.stage === "REJECTED" && !input.note?.trim()) throw AppError.badRequest("REASON_REQUIRED", "Write why the candidate is being rejected.");
    // Moving away from an offer cancels it.
    const clearOffer = a.stage === "OFFER" ? { offerCtcPaise: null, offerJoiningDate: null, offerExtendedAt: null, offerResponse: null } : {};
    await this.db.jobApplication.update({ where: { id }, data: { stage: input.stage, stageHistory: this.history(a, input.stage, auth.displayName, input.note ?? null), rejectionReason: input.stage === "REJECTED" ? (input.note ?? null) : null, ...clearOffer } });
    await this.audit.record({ action: "recruitment.candidate_move", entityType: "JobApplication", entityId: id, actor: auth, changes: { from: a.stage, to: input.stage }, meta });
    return this.candidate(auth, id);
  }

  async makeOffer(auth: AuthContext, id: string, input: OfferInput, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const a = await this.appOrThrow(auth, id);
    if (a.stage !== "INTERVIEW" && a.stage !== "OFFER") throw AppError.conflict("NOT_READY_FOR_OFFER", "An offer can be made once the candidate has reached the interview stage.");
    if (a.offerResponse === "ACCEPTED") throw AppError.conflict("OFFER_ACCEPTED", "The offer has already been accepted.");
    await this.db.jobApplication.update({ where: { id }, data: { stage: "OFFER", stageHistory: a.stage === "OFFER" ? a.stageHistory : this.history(a, "OFFER", auth.displayName, null), offerCtcPaise: toPaise(input.ctc), offerJoiningDate: input.joiningDate, offerExtendedAt: new Date(), offerResponse: "PENDING" } });
    await this.audit.record({ action: "recruitment.offer", entityType: "JobApplication", entityId: id, actor: auth, changes: { joiningDate: input.joiningDate }, meta });
    return this.candidate(auth, id);
  }

  async respondToOffer(auth: AuthContext, id: string, accepted: boolean, note: string | null, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const a = await this.appOrThrow(auth, id);
    if (a.stage !== "OFFER" || a.offerResponse !== "PENDING") throw AppError.conflict("NO_OFFER_WAITING", "There is no offer waiting for an answer.");
    if (accepted) await this.db.jobApplication.update({ where: { id }, data: { offerResponse: "ACCEPTED", stageHistory: [...a.stageHistory, { stage: "OFFER", at: new Date(), byName: auth.displayName, note: note ?? "Offer accepted" }] } });
    else await this.db.jobApplication.update({ where: { id }, data: { stage: "WITHDRAWN", offerResponse: null, stageHistory: this.history(a, "WITHDRAWN", auth.displayName, note ?? "Offer declined") } });
    await this.audit.record({ action: "recruitment.offer_response", entityType: "JobApplication", entityId: id, actor: auth, changes: { accepted }, meta });
    return this.candidate(auth, id);
  }

  /** Creates the employee record from the candidate. Their gender, birth date and the like are filled in later, as for an imported person. */
  async hire(auth: AuthContext, id: string, input: HireInput, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const a = await this.appOrThrow(auth, id);
    if (a.stage === "HIRED") throw AppError.conflict("ALREADY_HIRED", "This person has already been hired.");
    if (a.stage !== "OFFER" || a.offerResponse !== "ACCEPTED") throw AppError.conflict("OFFER_NOT_ACCEPTED", "Record that the candidate accepted the offer before hiring.");
    const parsed = employeeImportRowSchema.safeParse({ firstName: a.firstName, lastName: a.lastName, mobile: a.mobile ?? "", personalEmail: a.email, dateOfJoining: input.dateOfJoining, centreId: input.centreId, departmentId: input.departmentId, designationId: input.designationId, employmentType: input.employmentType, reportingManagerId: input.reportingManagerId });
    if (!parsed.success) throw AppError.badRequest("INVALID_HIRE", parsed.error.issues[0]?.message ?? "Check the joining details.");
    const created = await this.employees.create(auth, parsed.data, meta);
    await this.db.jobApplication.update({ where: { id }, data: { stage: "HIRED", hiredEmployeeId: created.id, stageHistory: this.history(a, "HIRED", auth.displayName, `Joins on ${input.dateOfJoining}`) } });
    await this.audit.record({ action: "recruitment.hire", entityType: "JobApplication", entityId: id, actor: auth, changes: { employeeId: created.id, dateOfJoining: input.dateOfJoining }, meta });
    return this.candidate(auth, id);
  }

  // --------------------------------------------------------------------- interviews
  private async interviewDtos(auth: AuthContext, rows: InterviewRow[]): Promise<InterviewDto[]> {
    if (!rows.length) return [];
    const people = new Map((await this.db.employee.findMany({ where: { id: { $in: [...new Set(rows.flatMap((r) => [...r.interviewerIds, ...r.feedback.map((f) => f.interviewerId)]))] } } })).map((e) => [e.id, e]));
    const name = (id: string) => (people.get(id) ? fullName(people.get(id)!) : "Former employee");
    return rows.map((r) => {
      const mine = !!auth.employeeId && r.interviewerIds.includes(auth.employeeId);
      const gave = mine && r.feedback.some((f) => f.interviewerId === auth.employeeId);
      // A recruiter sees everything. An interviewer sees colleagues' feedback only after giving their own, so it cannot sway them.
      const feedback = this.canRead(auth) ? r.feedback : gave ? r.feedback : [];
      return {
        id: r.id,
        applicationId: r.applicationId,
        round: r.round,
        mode: r.mode,
        scheduledAt: r.scheduledAt.toISOString(),
        durationMinutes: r.durationMinutes,
        location: r.location,
        interviewers: r.interviewerIds.map((i) => ({ id: i, name: name(i), submitted: r.feedback.some((f) => f.interviewerId === i) })),
        status: r.status,
        feedback: feedback.map((f) => ({ interviewer: { id: f.interviewerId, name: name(f.interviewerId) }, rating: f.rating, recommendation: f.recommendation, comment: f.comment, submittedAt: f.submittedAt.toISOString() })),
        can: { feedback: mine && !gave && r.status === "SCHEDULED", cancel: this.canManage(auth) && r.status === "SCHEDULED" },
      };
    });
  }

  private async tellEmployees(organizationId: string, employeeIds: string[], n: { kind: string; title: string; body?: string; link: string; email: { buttonLabel: string } }) {
    if (!employeeIds.length) return;
    const users = await this.db.user.findMany({ where: { employeeId: { $in: employeeIds } } });
    await this.notifications.notify(
      users.map((u) => u.id),
      { organizationId, ...n },
    );
  }

  async schedule(auth: AuthContext, applicationId: string, input: InterviewInput, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const a = await this.appOrThrow(auth, applicationId);
    if (!OPEN_STAGES.includes(a.stage)) throw AppError.conflict("CANDIDATE_CLOSED", "This candidate is no longer in the hiring process.");
    const interviewers = await this.db.employee.findMany({ where: { id: { $in: input.interviewerIds }, organizationId: auth.organizationId, deletedAt: null, status: { $in: ACTIVE_EMPLOYEE } } });
    if (interviewers.length !== new Set(input.interviewerIds).size) throw AppError.badRequest("INTERVIEWER_NOT_FOUND", "Every interviewer must be an active employee.");
    const when = new Date(input.scheduledAt.length === 16 ? `${input.scheduledAt}:00+05:30` : input.scheduledAt);
    if (Number.isNaN(when.getTime())) throw AppError.badRequest("INVALID_TIME", "Choose a valid date and time.");
    const row = await this.db.interview.create({ data: { organizationId: auth.organizationId, applicationId, round: input.round, mode: input.mode, scheduledAt: when, durationMinutes: input.durationMinutes, location: input.location ?? null, interviewerIds: [...new Set(input.interviewerIds)], status: "SCHEDULED", createdById: auth.userId } });
    if (a.stage === "APPLIED" || a.stage === "SCREENING") await this.db.jobApplication.update({ where: { id: applicationId }, data: { stage: "INTERVIEW", stageHistory: this.history(a, "INTERVIEW", auth.displayName, `${input.round} scheduled`) } });
    await this.audit.record({ action: "recruitment.interview_schedule", entityType: "Interview", entityId: row.id, actor: auth, changes: { round: input.round, interviewers: row.interviewerIds.length }, meta });
    await this.tellEmployees(auth.organizationId, row.interviewerIds, { kind: "recruitment.interview", title: `Interview: ${input.round} with ${fullName(a)}`, body: `${when.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}${input.location ? `, ${input.location}` : ""}`, link: "/recruitment/interviews", email: { buttonLabel: "Open my interviews" } });
    return this.candidate(auth, applicationId);
  }

  private async interviewOrThrow(auth: AuthContext, id: string): Promise<InterviewRow> {
    const i = await this.db.interview.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!i) throw AppError.notFound("Interview");
    return i;
  }

  async cancelInterview(auth: AuthContext, id: string, meta: RequestMeta): Promise<CandidateDto> {
    this.assertManage(auth);
    const i = await this.interviewOrThrow(auth, id);
    if (i.status !== "SCHEDULED") throw AppError.conflict("NOT_SCHEDULED", "Only a scheduled interview can be cancelled.");
    await this.db.interview.update({ where: { id }, data: { status: "CANCELLED" } });
    await this.audit.record({ action: "recruitment.interview_cancel", entityType: "Interview", entityId: id, actor: auth, changes: { round: i.round }, meta });
    const a = await this.db.jobApplication.findByIdOrThrow(i.applicationId);
    await this.tellEmployees(auth.organizationId, i.interviewerIds, { kind: "recruitment.interview_cancelled", title: `Interview cancelled: ${i.round} with ${fullName(a)}`, link: "/recruitment/interviews", email: { buttonLabel: "Open my interviews" } });
    return this.candidate(auth, i.applicationId);
  }

  async submitFeedback(auth: AuthContext, id: string, input: InterviewFeedbackInput, meta: RequestMeta): Promise<InterviewDto> {
    const i = await this.interviewOrThrow(auth, id);
    if (!auth.employeeId || !i.interviewerIds.includes(auth.employeeId)) throw AppError.notFound("Interview");
    if (i.status !== "SCHEDULED") throw AppError.conflict("NOT_OPEN", i.status === "COMPLETED" ? "All feedback is in; this interview is complete." : "This interview was cancelled.");
    if (i.feedback.some((f) => f.interviewerId === auth.employeeId)) throw AppError.conflict("ALREADY_GIVEN", "You have already given feedback for this interview.");
    const feedback = [...i.feedback, { interviewerId: auth.employeeId, rating: input.rating, recommendation: input.recommendation, comment: input.comment, submittedAt: new Date() }];
    const done = i.interviewerIds.every((e) => feedback.some((f) => f.interviewerId === e));
    const row = await this.db.interview.update({ where: { id }, data: { feedback, status: done ? "COMPLETED" : "SCHEDULED" } });
    await this.audit.record({ action: "recruitment.feedback", entityType: "Interview", entityId: id, actor: auth, changes: { rating: input.rating, recommendation: input.recommendation }, meta });
    return (await this.interviewDtos(auth, [row]))[0]!;
  }

  async myInterviews(auth: AuthContext): Promise<{ items: MyInterviewDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const rows = await this.db.interview.findMany({ where: { interviewerIds: auth.employeeId, status: { $ne: "CANCELLED" } }, orderBy: [{ scheduledAt: "desc" }], take: 100 });
    if (!rows.length) return { items: [] };
    const apps = new Map((await this.db.jobApplication.findMany({ where: { id: { $in: rows.map((r) => r.applicationId) } } })).map((a) => [a.id, a]));
    const jobs = new Map((await this.db.jobOpening.findMany({ where: { id: { $in: [...new Set([...apps.values()].map((a) => a.jobId))] } } })).map((j) => [j.id, j]));
    const dtos = await this.interviewDtos(auth, rows);
    return {
      items: dtos.map((interview) => {
        const a = apps.get(interview.applicationId)!;
        return { interview, candidate: { id: a.id, name: fullName(a), job: jobs.get(a.jobId)?.title ?? "" } };
      }),
    };
  }

  // ----------------------------------------------------------------------- people
  /** Active employees to pick as interviewers or a hiring manager. */
  async people(auth: AuthContext, search?: string): Promise<{ items: PersonOptionDto[] }> {
    this.assertManage(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, deletedAt: null, status: { $in: ACTIVE_EMPLOYEE } };
    if (search) where.$or = [{ firstName: contains(search) }, { lastName: contains(search) }, { employeeCode: contains(search) }];
    const rows: EmployeeRow[] = await this.db.employee.findMany({ where, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], take: 30 });
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: rows.map((r) => r.id) }, effectiveTo: null } });
    const posts = new Map((await this.db.designation.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.designationId))] } } })).map((d) => [d.id, d.name]));
    return { items: rows.map((e) => ({ id: e.id, employeeCode: e.employeeCode, name: fullName(e), designation: posts.get(employments.find((m) => m.employeeId === e.id)?.designationId ?? "") ?? null })) };
  }
}
