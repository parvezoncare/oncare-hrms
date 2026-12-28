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
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "SELF"; centreId?: string };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let deptId: string;
let postId: string;
async function person(grants: Grant[] = EMPLOYEE): Promise<Person> {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `T${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);

let agent: Person;
let agent2: Person;
let asker: Person;
let other: Person;
let ticketId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  deptId = d.id;
  postId = p.id;
  agent = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  // An HR executive works within a centre, and can still work on tickets.
  agent2 = await person([{ roleKey: "HR_EXECUTIVE", scopeType: "CENTRE", centreId: s.c2.id }, ...EMPLOYEE]);
  asker = await person();
  other = await person();
});
afterAll(async () => {
  await ctx.close();
});

const ticket = (over: Record<string, unknown> = {}) => ({ subject: "Salary slip shows wrong days", description: "My payslip counts 3 days of leave I did not take.", category: "PAYROLL", priority: "HIGH", ...over });

describe("helpdesk tickets", () => {
  it("are raised by anyone, numbered, and given a reply-by time from their priority", async () => {
    expect((await post(asker.token, "/helpdesk/tickets", ticket({ subject: "" }))).status).toBe(422);
    expect((await post(asker.token, "/helpdesk/tickets", ticket({ category: "GOSSIP" }))).status).toBe(422);
    const t = await post(asker.token, "/helpdesk/tickets", ticket());
    expect(t.status).toBe(201);
    ticketId = t.body.id;
    expect(t.body).toMatchObject({ number: 1001, status: "OPEN", priority: "HIGH", assignee: null, overdue: false, requester: { employeeCode: expect.any(String) }, can: { comment: true, manage: false, close: true, reopen: false } });
    const hours = (Date.parse(t.body.dueAt) - Date.parse(t.body.createdAt)) / 3_600_000;
    expect(Math.round(hours)).toBe(8);
    expect((await post(asker.token, "/helpdesk/tickets", ticket({ priority: "LOW", subject: "Parking" }))).body.number).toBe(1002);
    expect((await get(agent.token, "/notifications")).body.items[0].title).toContain("New ticket #1002");
    expect((await get(agent2.token, "/notifications")).body.items.length).toBeGreaterThan(0);
  });

  it("are private to the person who raised them and the people who work on tickets", async () => {
    expect((await get(other.token, `/helpdesk/tickets/${ticketId}`)).status).toBe(404);
    expect((await get(other.token, "/helpdesk/tickets")).status).toBe(403);
    expect((await get(other.token, "/helpdesk/summary")).status).toBe(403);
    expect((await get(other.token, "/helpdesk/tickets/me")).body.items).toEqual([]);
    expect((await get(asker.token, "/helpdesk/tickets/me")).body.total).toBe(2);
    expect((await post(other.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Me too" })).status).toBe(404);
    expect((await get(agent2.token, `/helpdesk/tickets/${ticketId}`)).status).toBe(200);
  });

  it("are replied to, with internal notes the requester never sees, and the first reply is timed", async () => {
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Secret", internal: true })).body.error.code).toBe("NOT_AGENT");
    expect((await post(agent.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "" })).status).toBe(422);
    const note = await post(agent.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Check the LOP days with attendance first.", internal: true });
    expect(note.body.comments).toHaveLength(1);
    expect(note.body.firstResponseAt).toBeNull();
    expect((await get(asker.token, `/helpdesk/tickets/${ticketId}`)).body.comments).toEqual([]);

    const reply = await post(agent.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Looking into it now." });
    expect(reply.body).toMatchObject({ status: "IN_PROGRESS", assignee: { name: expect.any(String) }, firstResponseAt: expect.any(String) });
    expect(reply.body.comments).toHaveLength(2);
    const seen = await get(asker.token, `/helpdesk/tickets/${ticketId}`);
    expect(seen.body.comments.map((c: { body: string }) => c.body)).toEqual(["Looking into it now."]);
    expect(seen.body.comments[0].authorIsAgent).toBe(true);
    expect((await get(asker.token, "/notifications")).body.items[0].title).toContain("Reply on ticket #1001");

    const back = await post(asker.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Thank you, the slip is for March." });
    expect(back.body.comments).toHaveLength(2);
    expect((await get(agent.token, "/notifications")).body.items[0].title).toContain("replied on ticket #1001");
  });

  it("are assigned only to people who work on tickets, and moved through their statuses", async () => {
    expect((await get(agent.token, "/helpdesk/agents")).body.items.map((a: { userId: string }) => a.userId)).toEqual(expect.arrayContaining([agent.userId, agent2.userId]));
    expect((await post(agent.token, `/helpdesk/tickets/${ticketId}/assign`, { assigneeUserId: asker.userId })).body.error.code).toBe("NOT_AN_AGENT");
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/assign`, { assigneeUserId: agent2.userId })).status).toBe(403);
    const assigned = await post(agent.token, `/helpdesk/tickets/${ticketId}/assign`, { assigneeUserId: agent2.userId });
    expect(assigned.body.assignee.userId).toBe(agent2.userId);
    expect((await get(agent2.token, "/notifications")).body.items[0].title).toContain("is assigned to you");
    expect((await get(agent.token, "/helpdesk/tickets?assignee=me")).body.total).toBe(0);
    expect((await get(agent.token, `/helpdesk/tickets?assignee=${agent2.userId}`)).body.total).toBe(1);
    expect((await get(agent.token, "/helpdesk/tickets?assignee=none")).body.total).toBe(1);

    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/status`, { status: "RESOLVED" })).status).toBe(403);
    expect((await post(agent2.token, `/helpdesk/tickets/${ticketId}/status`, { status: "WAITING" })).body.status).toBe("WAITING");
    expect((await get(asker.token, "/notifications")).body.items[0].title).toContain("needs your reply");
    // The requester answering a waiting ticket sends it back to the agents.
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "Here is the slip." })).body.status).toBe("IN_PROGRESS");
    const done = await post(agent2.token, `/helpdesk/tickets/${ticketId}/status`, { status: "RESOLVED" });
    expect(done.body).toMatchObject({ status: "RESOLVED", can: { reopen: true } });
    expect(done.body.resolvedAt).not.toBeNull();
  });

  it("can be reopened, closed by the requester, and then take no more replies", async () => {
    const reopened = await post(asker.token, `/helpdesk/tickets/${ticketId}/reopen`);
    expect(reopened.body).toMatchObject({ status: "OPEN", resolvedAt: null });
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/reopen`)).body.error.code).toBe("NOT_DONE");
    const closed = await post(asker.token, `/helpdesk/tickets/${ticketId}/status`, { status: "CLOSED" });
    expect(closed.body).toMatchObject({ status: "CLOSED", can: { comment: false, close: false, reopen: true } });
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/comments`, { body: "One more thing" })).body.error.code).toBe("CLOSED");
    expect((await post(agent.token, `/helpdesk/tickets/${ticketId}/status`, { status: "IN_PROGRESS" })).body.error.code).toBe("CLOSED");
    expect((await post(asker.token, `/helpdesk/tickets/${ticketId}/reopen`)).body.status).toBe("OPEN");
  });

  it("show agents what is overdue and how fast replies come", async () => {
    // Make the low priority ticket late without a reply.
    const low = (await get(agent.token, "/helpdesk/tickets?search=Parking")).body.items[0];
    expect(low.overdue).toBe(false);
    await ctx.db.ticket.update({ where: { id: low.id }, data: { dueAt: new Date(Date.now() - 3_600_000) } });
    expect((await get(agent.token, "/helpdesk/tickets?overdue=true")).body.items.map((t: { id: string }) => t.id)).toEqual([low.id]);
    expect((await get(agent.token, "/helpdesk/tickets?search=%231002")).body.items).toHaveLength(1);
    const sum = await get(agent.token, "/helpdesk/summary");
    expect(sum.body).toMatchObject({ overdue: 1, unassigned: 1 });
    expect(sum.body.open + sum.body.inProgress + sum.body.waiting).toBe(2);
    expect(sum.body.averageFirstResponseHours).toBeGreaterThanOrEqual(0);
    expect((await get(agent.token, "/helpdesk/tickets?group=open&category=PAYROLL")).body.total).toBe(2);
    expect((await get(agent.token, "/helpdesk/tickets?group=open&category=IT_SUPPORT")).body.total).toBe(0);
    expect((await get(agent.token, "/helpdesk/tickets?group=done")).body.total).toBe(0);
  });
});
