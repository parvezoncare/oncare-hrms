import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
const api = (p: string) => `/api/v1${p}`;
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "TEAM" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let deptId: string;
let postId: string;
async function person(grants: Grant[] = EMPLOYEE): Promise<Person> {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `H${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const patch = (token: string, path: string, body: Record<string, unknown>) => ctx.http().patch(api(path)).set(bearer(token)).send(body);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

let recruiter: Person;
let hr: Person;
let alice: Person; // interviewer, a manager
let bala: Person; // interviewer, an ordinary employee
let outsider: Person;
let jobId: string;

const candidate = (token: string, job: string, over: Record<string, string> = {}, file: { data: Buffer; name: string; type: string } | null = { data: PDF, name: "cv.pdf", type: "application/pdf" }) => {
  const r = ctx
    .http()
    .post(api(`/recruitment/jobs/${job}/candidates`))
    .set(bearer(token))
    .field("firstName", over.firstName ?? "Meera")
    .field("lastName", over.lastName ?? "Nair")
    .field("email", over.email ?? "Meera.Nair@Example.com")
    .field("mobile", over.mobile ?? "9876543210")
    .field("source", over.source ?? "REFERRAL")
    .field("currentCompany", over.currentCompany ?? "City Hospital")
    .field("experienceYears", over.experienceYears ?? "4")
    .field("currentCtc", over.currentCtc ?? "480000")
    .field("expectedCtc", over.expectedCtc ?? "600000");
  return file ? r.attach("resume", file.data, { filename: file.name, contentType: file.type }) : r;
};

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Staff Nurse" } });
  deptId = d.id;
  postId = p.id;
  recruiter = await person([{ roleKey: "RECRUITER", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  hr = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  alice = await person([{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, ...EMPLOYEE]);
  bala = await person();
  outsider = await person();
});
afterAll(async () => {
  await ctx.close();
});

describe("job openings", () => {
  it("are created by recruiters, checked, and listed with their pipeline counts", async () => {
    expect((await get(outsider.token, "/recruitment/jobs")).status).toBe(403);
    expect((await post(outsider.token, "/recruitment/jobs", { title: "Nurse", openings: 1 })).status).toBe(403);
    expect((await post(recruiter.token, "/recruitment/jobs", { title: "Nurse", openings: 0 })).status).toBe(422);
    expect((await post(recruiter.token, "/recruitment/jobs", { title: "", openings: 1 })).status).toBe(422);
    expect((await post(recruiter.token, "/recruitment/jobs", { title: "Nurse", openings: 1, hiringManagerId: "00000000-0000-7000-8000-000000000000" })).body.error.code).toBe("MANAGER_NOT_FOUND");
    const made = await post(recruiter.token, "/recruitment/jobs", { title: "Staff Nurse, ICU", openings: 2, centreId: s.c2.id, departmentId: deptId, designationId: postId, employmentType: "FULL_TIME", hiringManagerId: alice.employeeId, description: "Night shifts included" });
    expect(made.status).toBe(201);
    jobId = made.body.id;
    expect(made.body).toMatchObject({ title: "Staff Nurse, ICU", openings: 2, status: "OPEN", hiringManager: { id: alice.employeeId }, designation: { name: "Staff Nurse" }, counts: { total: 0, active: 0, hired: 0 } });
    expect((await put(recruiter.token, `/recruitment/jobs/${jobId}`, { title: "Staff Nurse, ICU (night)", openings: 2, description: "Night shifts included" })).body.title).toBe("Staff Nurse, ICU (night)");
    const list = await get(recruiter.token, "/recruitment/jobs?status=OPEN&search=icu");
    expect(list.body.items.map((j: { id: string }) => j.id)).toEqual([jobId]);
    expect((await get(recruiter.token, "/recruitment/jobs?status=CLOSED")).body.items).toEqual([]);
  });
});

describe("candidates", () => {
  let cid: string;
  it("are added with a resume that is checked by content, once per opening", async () => {
    expect((await candidate(outsider.token, jobId)).status).toBe(403);
    expect((await candidate(recruiter.token, jobId, {}, { data: PNG, name: "me.png", type: "image/png" })).body.error.code).toBe("FILE_TYPE_NOT_ALLOWED");
    expect((await candidate(recruiter.token, jobId, { email: "not-an-email" })).status).toBe(422);
    expect((await candidate(recruiter.token, jobId, { mobile: "12345" })).status).toBe(422);
    const made = await candidate(recruiter.token, jobId);
    expect(made.status).toBe(201);
    cid = made.body.id;
    expect(made.body).toMatchObject({ name: "Meera Nair", email: "meera.nair@example.com", stage: "APPLIED", hasResume: true, resumeName: "cv.pdf", currentCtc: 480000, expectedCtc: 600000, can: { manage: true, seeMoney: true } });
    expect((await candidate(recruiter.token, jobId, { email: "MEERA.NAIR@example.com" })).body.error.code).toBe("ALREADY_APPLIED");

    const file = await get(recruiter.token, `/recruitment/candidates/${cid}/resume`);
    expect(file.status).toBe(200);
    expect(file.headers["content-disposition"]).toContain("attachment");
    expect(file.headers["content-type"]).toContain("application/pdf");
    expect((await get(outsider.token, `/recruitment/candidates/${cid}/resume`)).status).toBe(404);
    expect((await get(outsider.token, `/recruitment/candidates/${cid}`)).status).toBe(404);

    const pipeline = await get(recruiter.token, `/recruitment/jobs/${jobId}/pipeline`);
    expect(pipeline.body.candidates).toHaveLength(1);
    expect(pipeline.body.job.counts).toMatchObject({ total: 1, active: 1 });
    expect((await get(recruiter.token, "/recruitment/candidates?search=meera")).body.items).toHaveLength(1);
    expect((await get(recruiter.token, "/recruitment/candidates?search=zzz")).body.items).toHaveLength(0);
  });

  it("move through stages, and a rejection needs a reason and can be reopened", async () => {
    expect((await post(outsider.token, `/recruitment/candidates/${cid}/move`, { stage: "SCREENING" })).status).toBe(403);
    expect((await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "HIRED" })).status).toBe(422);
    expect((await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "APPLIED" })).body.error.code).toBe("SAME_STAGE");
    expect((await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "SCREENING", note: "Phone screen done" })).body.stage).toBe("SCREENING");
    expect((await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "REJECTED" })).body.error.code).toBe("REASON_REQUIRED");
    const rejected = await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "REJECTED", note: "Needs more ICU experience" });
    expect(rejected.body).toMatchObject({ stage: "REJECTED", rejectionReason: "Needs more ICU experience" });
    const back = await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "SCREENING" });
    expect(back.body).toMatchObject({ stage: "SCREENING", rejectionReason: null });
    expect(back.body.stageHistory.map((h: { stage: string }) => h.stage)).toEqual(["APPLIED", "SCREENING", "REJECTED", "SCREENING"]);
  });

  it("are shown to interviewers without pay or history, and feedback stays private until they give their own", async () => {
    const tooFew = await post(recruiter.token, `/recruitment/candidates/${cid}/interviews`, { round: "Technical", scheduledAt: "2030-01-10T10:00", interviewerIds: [] });
    expect(tooFew.status).toBe(422);
    const ghost = await post(recruiter.token, `/recruitment/candidates/${cid}/interviews`, { round: "Technical", scheduledAt: "2030-01-10T10:00", interviewerIds: ["00000000-0000-7000-8000-000000000000"] });
    expect(ghost.body.error.code).toBe("INTERVIEWER_NOT_FOUND");
    expect((await post(outsider.token, `/recruitment/candidates/${cid}/interviews`, { round: "Technical", scheduledAt: "2030-01-10T10:00", interviewerIds: [alice.employeeId] })).status).toBe(403);

    const scheduled = await post(recruiter.token, `/recruitment/candidates/${cid}/interviews`, { round: "Technical round", mode: "VIDEO", scheduledAt: "2030-01-10T10:00", durationMinutes: 60, location: "meet.example.com/abc", interviewerIds: [alice.employeeId, bala.employeeId] });
    expect(scheduled.status).toBe(201);
    expect(scheduled.body.stage).toBe("INTERVIEW");
    const iv = scheduled.body.interviews[0];
    expect(iv).toMatchObject({ round: "Technical round", mode: "VIDEO", status: "SCHEDULED", durationMinutes: 60 });
    expect(iv.interviewers.map((i: { submitted: boolean }) => i.submitted)).toEqual([false, false]);
    expect((await get(alice.token, "/notifications")).body.items[0].title).toContain("Interview: Technical round");

    // An interviewer can open the candidate, but not the money or the history.
    const seen = await get(alice.token, `/recruitment/candidates/${cid}`);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ name: "Meera Nair", currentCtc: null, expectedCtc: null, stageHistory: [], offer: null, can: { manage: false, seeMoney: false } });
    expect((await get(alice.token, `/recruitment/candidates/${cid}/resume`)).status).toBe(200);
    expect((await get(alice.token, "/recruitment/jobs")).status).toBe(403);
    expect((await get(outsider.token, `/recruitment/candidates/${cid}`)).status).toBe(404);

    const mine = await get(bala.token, "/recruitment/interviews/me");
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ candidate: { id: cid, name: "Meera Nair", job: "Staff Nurse, ICU (night)" }, interview: { can: { feedback: true } } });
    expect((await get(outsider.token, "/recruitment/interviews/me")).body.items).toEqual([]);

    // Feedback.
    const body = { rating: 4, recommendation: "HIRE", comment: "Strong clinical knowledge." };
    expect((await post(outsider.token, `/recruitment/interviews/${iv.id}/feedback`, body)).status).toBe(404);
    expect((await post(alice.token, `/recruitment/interviews/${iv.id}/feedback`, { ...body, rating: 9 })).status).toBe(422);
    expect((await post(alice.token, `/recruitment/interviews/${iv.id}/feedback`, { ...body, comment: "" })).status).toBe(422);
    const first = await post(alice.token, `/recruitment/interviews/${iv.id}/feedback`, body);
    expect(first.status).toBe(201);
    expect(first.body.status).toBe("SCHEDULED");
    expect(first.body.feedback).toHaveLength(1);
    expect((await post(alice.token, `/recruitment/interviews/${iv.id}/feedback`, body)).body.error.code).toBe("ALREADY_GIVEN");

    // Bala has not given feedback yet, so Alice's is hidden from them.
    const balaView = await get(bala.token, `/recruitment/candidates/${cid}`);
    expect(balaView.body.interviews[0].feedback).toEqual([]);
    expect(balaView.body.interviews[0].interviewers.find((i: { id: string }) => i.id === alice.employeeId).submitted).toBe(true);
    const recruiterView = await get(recruiter.token, `/recruitment/candidates/${cid}`);
    expect(recruiterView.body.interviews[0].feedback).toHaveLength(1);

    const second = await post(bala.token, `/recruitment/interviews/${iv.id}/feedback`, { rating: 3, recommendation: "MAYBE", comment: "Needs ICU exposure." });
    expect(second.body.status).toBe("COMPLETED");
    expect(second.body.feedback).toHaveLength(2);
    expect((await get(alice.token, `/recruitment/candidates/${cid}`)).body.interviews[0].feedback).toHaveLength(2);
    expect((await post(recruiter.token, `/recruitment/interviews/${iv.id}/cancel`)).body.error.code).toBe("NOT_SCHEDULED");
    const pipeline = await get(recruiter.token, `/recruitment/jobs/${jobId}/pipeline`);
    expect(pipeline.body.candidates[0]).toMatchObject({ interviews: 1, averageRating: 3.5, stage: "INTERVIEW" });
  });

  it("can be cancelled and rescheduled", async () => {
    const again = await post(recruiter.token, `/recruitment/candidates/${cid}/interviews`, { round: "HR round", scheduledAt: "2030-01-12T15:30", interviewerIds: [bala.employeeId] });
    const id = again.body.interviews.find((i: { round: string }) => i.round === "HR round").id;
    const cancelled = await post(recruiter.token, `/recruitment/interviews/${id}/cancel`);
    expect(cancelled.body.interviews.find((i: { id: string }) => i.id === id).status).toBe("CANCELLED");
    expect((await post(bala.token, `/recruitment/interviews/${id}/feedback`, { rating: 3, recommendation: "MAYBE", comment: "x" })).body.error.code).toBe("NOT_OPEN");
    expect((await get(bala.token, "/recruitment/interviews/me")).body.items).toHaveLength(1);
  });

  describe("an offer and a hire", () => {
    it("needs the interview stage, an accepted offer, and someone allowed to create employees", async () => {
      // Only the name and email are needed; everything else may be left out.
      const bare = await ctx.http().post(api(`/recruitment/jobs/${jobId}/candidates`)).set(bearer(recruiter.token)).field("firstName", "Bare").field("lastName", "Minimum").field("email", "bare@example.com");
      expect(bare.status).toBe(201);
      expect(bare.body).toMatchObject({ source: "OTHER", mobile: null, experienceYears: null, currentCtc: null, hasResume: false });
      const early = await candidate(recruiter.token, jobId, { email: "early@example.com", firstName: "Early", lastName: "Bird" }, null);
      expect(early.status).toBe(201);
      expect(early.body.hasResume).toBe(false);
      expect((await post(recruiter.token, `/recruitment/candidates/${early.body.id}/offer`, { ctc: 500000, joiningDate: "2030-02-01" })).body.error.code).toBe("NOT_READY_FOR_OFFER");

      expect((await post(recruiter.token, `/recruitment/candidates/${cid}/offer`, { ctc: 0, joiningDate: "2030-02-01" })).status).toBe(422);
      const offered = await post(recruiter.token, `/recruitment/candidates/${cid}/offer`, { ctc: 540000, joiningDate: "2030-02-01" });
      expect(offered.body).toMatchObject({ stage: "OFFER", offer: { ctc: 540000, joiningDate: "2030-02-01", response: "PENDING" } });
      const hireBody = { dateOfJoining: "2030-02-01", centreId: s.c2.id, departmentId: deptId, designationId: postId, employmentType: "FULL_TIME" };
      expect((await post(hr.token, `/recruitment/candidates/${cid}/hire`, hireBody)).body.error.code).toBe("OFFER_NOT_ACCEPTED");
      expect((await post(recruiter.token, `/recruitment/candidates/${cid}/offer-response`, { accepted: true })).body.offer.response).toBe("ACCEPTED");
      expect((await post(recruiter.token, `/recruitment/candidates/${cid}/offer-response`, { accepted: true })).body.error.code).toBe("NO_OFFER_WAITING");

      // A recruiter cannot create employees; HR can.
      expect((await post(recruiter.token, `/recruitment/candidates/${cid}/hire`, hireBody)).status).toBe(403);
      expect((await get(recruiter.token, `/recruitment/candidates/${cid}`)).body.stage).toBe("OFFER");
      expect((await post(hr.token, `/recruitment/candidates/${cid}/hire`, { ...hireBody, dateOfJoining: "soon" })).status).toBe(422);
      const hired = await post(hr.token, `/recruitment/candidates/${cid}/hire`, hireBody);
      expect(hired.status).toBe(200);
      expect(hired.body.stage).toBe("HIRED");
      expect(hired.body.hiredEmployee).toMatchObject({ name: "Meera Nair", employeeCode: expect.stringMatching(/^[A-Z]+\d+$/) });
      const emp = await ctx.db.employee.findByIdOrThrow(hired.body.hiredEmployee.id);
      expect(emp).toMatchObject({ firstName: "Meera", lastName: "Nair", mobile: "9876543210", personalEmail: "meera.nair@example.com" });
      expect((await ctx.db.employment.findFirstOrThrow({ where: { employeeId: emp.id } })).designationId).toBe(postId);
      expect((await post(hr.token, `/recruitment/candidates/${cid}/hire`, hireBody)).body.error.code).toBe("ALREADY_HIRED");
      expect((await post(recruiter.token, `/recruitment/candidates/${cid}/move`, { stage: "REJECTED", note: "x" })).body.error.code).toBe("ALREADY_HIRED");
      const job = (await get(recruiter.token, "/recruitment/jobs")).body.items[0];
      expect(job.counts.hired).toBe(1);
    });

    it("withdraws a candidate who declines, and closed openings take no new candidates", async () => {
      const c = await candidate(recruiter.token, jobId, { email: "decline@example.com", firstName: "Dev", lastName: "Rao" }, null);
      await post(recruiter.token, `/recruitment/candidates/${c.body.id}/interviews`, { round: "Round 1", scheduledAt: "2030-03-01T11:00", interviewerIds: [alice.employeeId] });
      await post(recruiter.token, `/recruitment/candidates/${c.body.id}/offer`, { ctc: 450000, joiningDate: "2030-04-01" });
      const declined = await post(recruiter.token, `/recruitment/candidates/${c.body.id}/offer-response`, { accepted: false, note: "Took another job" });
      expect(declined.body).toMatchObject({ stage: "WITHDRAWN" });
      const closed = await patch(recruiter.token, `/recruitment/jobs/${jobId}/status`, { status: "CLOSED" });
      expect(closed.body).toMatchObject({ status: "CLOSED" });
      expect((await candidate(recruiter.token, jobId, { email: "late@example.com" }, null)).body.error.code).toBe("JOB_CLOSED");
      expect((await patch(recruiter.token, `/recruitment/jobs/${jobId}/status`, { status: "OPEN" })).body.status).toBe("OPEN");
    });
  });
});

describe("people for the forms", () => {
  it("lists active employees for recruiters only", async () => {
    const found = await get(recruiter.token, "/recruitment/people");
    expect(found.status).toBe(200);
    expect(found.body.items.length).toBeGreaterThan(3);
    expect((await get(outsider.token, "/recruitment/people")).status).toBe(403);
  });
});
