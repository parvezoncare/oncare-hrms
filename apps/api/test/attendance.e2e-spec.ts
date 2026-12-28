import { ensureCentreDefaults, ensureSystemRoles } from "@peopleos/database";
import { istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const SITE = { latitude: 12.9716, longitude: 77.5946 };

interface Person {
  employeeId: string;
  token: string;
}
let seq = 0;

/** An employee at a centre with their own login (Employee role, own records only). */
async function person(centre: "c1" | "c2", opts: { grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }[]; managerId?: string } = {}): Promise<Person & { email: string }> {
  const centreRow = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: centreRow.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const code = `A${++seq}`;
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, code, { dateOfJoining: new Date("2024-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({
    data: { employeeId: e.id, legalEntityId: centreRow.legalEntityId, centreId: centreRow.id, departmentId: dept.id, designationId: post.id, reportingManagerId: opts.managerId ?? null, effectiveFrom: new Date("2024-01-01") },
  });
  const u = await createUser(ctx, { employeeId: e.id, grants: opts.grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, email: u.email, token: (await login(ctx, u.email)).token };
}

/** Moves a person's punches back in time so the 30-second double-tap guard does not slow the tests down. */
async function age(employeeId: string, seconds: number) {
  const rows = await ctx.db.attendanceEvent.findMany({ where: { employeeId } });
  for (const r of rows) await ctx.db.attendanceEvent.model.collection.updateOne({ _id: r.id } as never, { $set: { at: new Date(r.at.getTime() - seconds * 1000) } });
}

const punch = (token: string, body: Record<string, unknown> = SITE) => ctx.http().post(api("/attendance/punch")).set(bearer(token)).send(body);

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
  // Centre One is geofenced (100 m); Centre Two has no coordinates, so anyone can punch there.
  await ctx.db.centre.update({ where: { id: s.c1.id }, data: { ...SITE, geofenceRadiusM: 100 } });
});
afterAll(async () => {
  await ctx.close();
});

describe("punching", () => {
  it("alternates IN and OUT, uses the server clock and records the distance", async () => {
    const p = await person("c1");
    const first = await punch(p.token, { ...SITE, accuracy: 12 });
    expect(first.status).toBe(200);
    expect(first.body.nextAction).toBe("OUT");
    expect(first.body.events).toHaveLength(1);
    expect(first.body.events[0]).toMatchObject({ type: "IN", withinGeofence: true, distanceM: 0, source: "WEB" });
    expect(first.body.day).toMatchObject({ status: "PRESENT", open: true, source: "AUTO" });
    expect(first.body.centre).toMatchObject({ name: "Centre One", geofence: true, radiusM: 100 });

    await age(p.employeeId, 3600);
    const second = await punch(p.token, SITE);
    expect(second.body.nextAction).toBe("IN");
    expect(second.body.events.map((e: { type: string }) => e.type)).toEqual(["IN", "OUT"]);
    expect(second.body.day).toMatchObject({ open: false, workedMinutes: 60 });
  });

  it("refuses a punch away from the centre, without a position, or with a vague one", async () => {
    const p = await person("c1");
    const far = await punch(p.token, { latitude: SITE.latitude + 0.01, longitude: SITE.longitude });
    expect(far.status).toBe(422);
    expect(far.body.error.code).toBe("OUTSIDE_GEOFENCE");
    expect(far.body.error.details.distanceM).toBeGreaterThan(1000);
    expect(far.body.error.details.radiusM).toBe(100);
    expect((await punch(p.token, {})).body.error.code).toBe("LOCATION_REQUIRED");
    expect((await punch(p.token, { ...SITE, accuracy: 900 })).body.error.code).toBe("LOCATION_INACCURATE");
    // nothing was recorded for the refused attempts
    expect(await ctx.db.attendanceEvent.count({ where: { employeeId: p.employeeId } })).toBe(0);
    // just inside the radius (about 60 m)
    const near = await punch(p.token, { latitude: SITE.latitude + 0.0005, longitude: SITE.longitude });
    expect(near.status).toBe(200);
    expect(near.body.events[0].distanceM).toBeGreaterThan(50);
    expect(near.body.events[0].distanceM).toBeLessThan(60);
  });

  it("does not ask for a location at a centre without coordinates", async () => {
    const p = await person("c2");
    const res = await punch(p.token, {});
    expect(res.status).toBe(200);
    expect(res.body.events[0]).toMatchObject({ type: "IN", withinGeofence: null, distanceM: null });
    expect(res.body.centre.geofence).toBe(false);
  });

  it("keeps the place a phone reports and shows where the day's first in and last out were made", async () => {
    const p = await person("c1");
    const inRes = await punch(p.token, { ...SITE, accuracy: 10, place: "  MG Road, Bengaluru  ", source: "MOBILE" });
    expect(inRes.status).toBe(200);
    expect(inRes.body.events[0]).toMatchObject({ type: "IN", source: "MOBILE", placeName: "MG Road, Bengaluru" });
    await age(p.employeeId, 3600);
    // The punch-out sends no place name: the history falls back to the centre's name, because it was inside the geofence.
    const outRes = await punch(p.token, { ...SITE, accuracy: 10, source: "MOBILE" });
    expect(outRes.status).toBe(200);
    expect(outRes.body.events[1]).toMatchObject({ type: "OUT", placeName: null });

    const date = inRes.body.date as string;
    const month = await ctx.http().get(api(`/attendance/me?month=${date.slice(0, 7)}`)).set(bearer(p.token));
    const day = month.body.days.find((d: { date: string }) => d.date === date);
    expect(day.inPlace).toMatchObject({ label: "MG Road, Bengaluru", latitude: SITE.latitude, longitude: SITE.longitude, withinGeofence: true });
    expect(day.outPlace).toMatchObject({ label: "Centre One", distanceM: 0, withinGeofence: true });
    // A day with no punches has no places.
    const empty = month.body.days.find((d: { date: string; firstIn: string | null }) => d.date !== date && d.firstIn === null);
    expect(empty.inPlace).toBeNull();
    expect(empty.outPlace).toBeNull();
  });

  it("does not store a place name without a position, and cuts nothing silently", async () => {
    const p = await person("c2");
    const res = await punch(p.token, { place: "Somewhere" });
    expect(res.status).toBe(200);
    expect(res.body.events[0].placeName).toBeNull();
    const q = await person("c2");
    expect((await punch(q.token, { ...SITE, place: "x".repeat(161) })).status).toBe(422);
  });

  it("treats a centre record that lacks its attendance settings as having no geofence, and start-up fills them in", async () => {
    const col = ctx.db.centre.model.collection;
    const fields = ["latitude", "longitude", "geofenceRadiusM", "workStart", "workEnd", "graceMinutes", "fullDayMinutes", "halfDayMinutes", "weeklyOffs", "requireSelfie"];
    const original = (await col.findOne({ _id: s.c2.id } as never)) as Record<string, unknown>;
    try {
      // A centre made before attendance existed has no such fields at all, which is not the same as null.
      await col.updateOne({ _id: s.c2.id } as never, { $unset: Object.fromEntries(fields.map((f) => [f, ""])) } as never);
      const p = await person("c2");
      const res = await punch(p.token, { ...SITE, place: "Somewhere" });
      expect(res.status).toBe(200);
      expect(res.body.centre).toMatchObject({ geofence: false, radiusM: 100, workStart: "09:00", workEnd: "18:00", requireSelfie: false });
      expect(await ensureCentreDefaults(ctx.db)).toBeGreaterThan(0);
      const fixed = (await col.findOne({ _id: s.c2.id } as never)) as Record<string, unknown>;
      expect(fixed).toMatchObject({ latitude: null, longitude: null, geofenceRadiusM: 100, workStart: "09:00", workEnd: "18:00", weeklyOffs: [0], requireSelfie: false });
      // Running it again changes nothing.
      expect(await ensureCentreDefaults(ctx.db)).toBe(0);
    } finally {
      await col.updateOne({ _id: s.c2.id } as never, { $set: Object.fromEntries(fields.filter((f) => f in original).map((f) => [f, original[f]])) } as never);
    }
  });

  it("ignores an accidental double tap", async () => {
    const p = await person("c2");
    expect((await punch(p.token, {})).status).toBe(200);
    const again = await punch(p.token, {});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("TOO_SOON");
    expect(await ctx.db.attendanceEvent.count({ where: { employeeId: p.employeeId } })).toBe(1);
  });

  it("needs an employee record behind the login, and the punch permission", async () => {
    const noEmployee = await createUser(ctx, { grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const { token } = await login(ctx, noEmployee.email);
    const res = await punch(token, SITE);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("NO_EMPLOYEE_PROFILE");
    const today = await ctx.http().get(api("/attendance/me/today")).set(bearer(token));
    expect(today.body).toMatchObject({ employeeLinked: false, day: null, centre: null });

    const recruiter = await createUser(ctx, { grants: [{ roleKey: "RECRUITER", scopeType: "ORGANIZATION" }] });
    expect((await punch((await login(ctx, recruiter.email)).token, SITE)).status).toBe(403);
    expect((await ctx.http().post(api("/attendance/punch")).send(SITE)).status).toBe(401);
  });

  it("never lets punches be edited or deleted", async () => {
    const p = await person("c2");
    await punch(p.token, {});
    const row = await ctx.db.attendanceEvent.findFirstOrThrow({ where: { employeeId: p.employeeId } });
    await expect(ctx.db.attendanceEvent.update({ where: { id: row.id }, data: { type: "OUT" } })).rejects.toThrow(/append-only/);
    await expect(ctx.db.attendanceEvent.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });
});

/** A small valid-looking JPEG: the signature bytes followed by filler. */
const fakeJpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
const asDataUrl = (b: Buffer) => `data:image/jpeg;base64,${b.toString("base64")}`;

describe("selfie with the punch", () => {
  it("is required where the centre says so, validated, stored privately and shown only to people who may see it", async () => {
    await ctx.db.centre.update({ where: { id: s.c2.id }, data: { requireSelfie: true } });
    try {
      const p = await person("c2");
      const missing = await punch(p.token, {});
      expect(missing.status).toBe(422);
      expect(missing.body.error.code).toBe("SELFIE_REQUIRED");
      expect((await punch(p.token, { selfie: asDataUrl(Buffer.from([0xff, 0xd8, 0xff, 0x00])) })).body.error.code).toBe("SELFIE_INVALID");
      expect((await punch(p.token, { selfie: asDataUrl(Buffer.concat([Buffer.from("not a jpeg"), Buffer.alloc(2000)])) })).body.error.code).toBe("SELFIE_INVALID");
      expect(await ctx.db.attendanceEvent.count({ where: { employeeId: p.employeeId } })).toBe(0);

      const bytes = fakeJpeg();
      const ok = await punch(p.token, { selfie: asDataUrl(bytes) });
      expect(ok.status).toBe(200);
      expect(ok.body.events[0].hasSelfie).toBe(true);
      expect(ok.body.centre.requireSelfie).toBe(true);
      const eventId = ok.body.events[0].id;
      const stored = await ctx.db.attendanceEvent.findByIdOrThrow(eventId);
      expect(stored.selfieKey).toMatch(/^selfies\/\d{4}\/[0-9a-f-]{36}\.jpg$/);

      const own = await ctx.http().get(api(`/attendance/events/${eventId}/selfie`)).set(bearer(p.token));
      expect(own.status).toBe(200);
      expect(own.headers["content-type"]).toContain("image/jpeg");
      expect(Buffer.compare(own.body, bytes)).toBe(0);
      expect((await ctx.http().get(api(`/attendance/events/${eventId}/selfie`)).set(bearer(admin))).status).toBe(200);
      const colleague = await person("c2");
      expect((await ctx.http().get(api(`/attendance/events/${eventId}/selfie`)).set(bearer(colleague.token))).status).toBe(404);
      expect((await ctx.http().get(api(`/attendance/events/${eventId}/selfie`))).status).toBe(401);

      const list = await ctx.http().get(api(`/attendance/employees/${p.employeeId}/events?date=${ok.body.date}`)).set(bearer(admin));
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0]).toMatchObject({ type: "IN", hasSelfie: true });
    } finally {
      await ctx.db.centre.update({ where: { id: s.c2.id }, data: { requireSelfie: false } });
    }
  });

  it("is optional elsewhere but still stored when sent", async () => {
    const p = await person("c2");
    const res = await punch(p.token, { selfie: asDataUrl(fakeJpeg()) });
    expect(res.status).toBe(200);
    expect(res.body.events[0].hasSelfie).toBe(true);
  });
});

describe("night shifts", () => {
  it("closes a punch-in from before midnight on the day it started, and starts fresh after a forgotten punch-out", async () => {
    const night = await person("c2");
    const startedAt = new Date(Date.now() - 10 * 3_600_000);
    await ctx.db.attendanceEvent.create({ data: { organizationId: ctx.orgId, employeeId: night.employeeId, centreId: s.c2.id, date: istDateKey(startedAt), type: "IN", at: startedAt, source: "WEB" } });
    const out = await punch(night.token, {});
    expect(out.body.events.map((e: { type: string }) => e.type)).toEqual(["IN", "OUT"]);
    expect(out.body.date).toBe(istDateKey(startedAt));
    expect(out.body.nextAction).toBe("IN");
    expect(out.body.day).toMatchObject({ open: false, workedMinutes: 600 });

    const forgot = await person("c2");
    const stale = new Date(Date.now() - 20 * 3_600_000);
    await ctx.db.attendanceEvent.create({ data: { organizationId: ctx.orgId, employeeId: forgot.employeeId, centreId: s.c2.id, date: istDateKey(stale), type: "IN", at: stale, source: "WEB" } });
    const fresh = await punch(forgot.token, {});
    expect(fresh.body.nextAction).toBe("OUT");
    expect(fresh.body.date).toBe(istDateKey(new Date()));
    expect(fresh.body.events.map((e: { type: string }) => e.type)).toEqual(["IN"]);
  });
});

describe("reading attendance", () => {
  it("shows a month with weekly offs, past absences and a summary", async () => {
    const p = await person("c2");
    const res = await ctx.http().get(api("/attendance/me?month=2025-01")).set(bearer(p.token));
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(31);
    expect(res.body.days.find((d: { date: string }) => d.date === "2025-01-05")).toMatchObject({ status: "WEEKLY_OFF", recorded: false });
    expect(res.body.days.find((d: { date: string }) => d.date === "2025-01-06")).toMatchObject({ status: "ABSENT", recorded: false });
    expect(res.body.summary).toMatchObject({ weeklyOff: 4, absent: 27, present: 0 });
  });

  it("leaves days before the joining date and in the future empty", async () => {
    const p = await person("c2");
    const res = await ctx.http().get(api("/attendance/me?month=2023-12")).set(bearer(p.token));
    expect(res.body.days.every((d: { status: unknown }) => d.status === null)).toBe(true);
    const nextYear = `${new Date().getUTCFullYear() + 1}-06`;
    const future = await ctx.http().get(api(`/attendance/me?month=${nextYear}`)).set(bearer(p.token));
    expect(future.body.days.every((d: { status: unknown }) => d.status === null)).toBe(true);
  });

  it("an employee sees only their own month, never the roster or anyone else", async () => {
    const a = await person("c2");
    const b = await person("c2");
    expect((await ctx.http().get(api("/attendance/me")).set(bearer(a.token))).status).toBe(200);
    expect((await ctx.http().get(api(`/attendance/employees/${b.employeeId}`)).set(bearer(a.token))).status).toBe(403);
    expect((await ctx.http().get(api("/attendance/team")).set(bearer(a.token))).status).toBe(403);
  });

  it("the daily roster covers everyone in scope, with counts and a status filter", async () => {
    const worker = await person("c2");
    await punch(worker.token, {});
    const res = await ctx.http().get(api("/attendance/team")).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.summary.total).toBe(res.body.total);
    expect(res.body.summary.present).toBeGreaterThanOrEqual(1);
    expect(res.body.summary.notMarked).toBeGreaterThanOrEqual(1);
    const row = res.body.items.find((i: { employee: { id: string } }) => i.employee.id === worker.employeeId);
    expect(row).toMatchObject({ status: "PRESENT", open: true, employee: { centre: "Centre Two", department: "Nursing c2", designation: "Nurse c2" } });
    const filtered = await ctx.http().get(api("/attendance/team?status=PRESENT")).set(bearer(admin));
    expect(filtered.body.items.every((i: { status: string }) => i.status === "PRESENT")).toBe(true);
    const past = await ctx.http().get(api("/attendance/team?date=2025-01-06&centreId=" + s.c2.id)).set(bearer(admin));
    expect(past.body.items.every((i: { status: string }) => i.status === "ABSENT")).toBe(true);
    const future = await ctx.http().get(api("/attendance/team?date=2999-01-01")).set(bearer(admin));
    expect(future.status).toBe(200);
    expect(future.body.items.every((i: { status: string }) => i.status === "NOT_MARKED" || i.status === "WEEKLY_OFF")).toBe(true);
  });

  it("a centre manager sees only their centre, and a reporting manager only their team", async () => {
    const mgr = await person("c1", { grants: [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }] });
    const boss = await person("c2", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }] });
    const report = await person("c2", { managerId: boss.employeeId });
    const other = await person("c2");
    const centreView = await ctx.http().get(api("/attendance/team")).set(bearer(mgr.token));
    expect(centreView.body.items.every((i: { employee: { centre: string } }) => i.employee.centre === "Centre One")).toBe(true);
    expect(centreView.body.items.some((i: { employee: { id: string } }) => i.employee.id === other.employeeId)).toBe(false);
    const teamView = await ctx.http().get(api("/attendance/team")).set(bearer(boss.token));
    const ids = teamView.body.items.map((i: { employee: { id: string } }) => i.employee.id);
    expect(ids).toContain(report.employeeId);
    expect(ids).not.toContain(other.employeeId);
  });
});

describe("manual corrections", () => {
  const put = (token: string, employeeId: string, date: string, body: Record<string, unknown>) => ctx.http().put(api(`/attendance/employees/${employeeId}/days/${date}`)).set(bearer(token)).send(body);

  it("HR can set a past day with times and a reason; it is audited and shown as manual", async () => {
    const p = await person("c2");
    const res = await put(admin, p.employeeId, "2025-01-06", { status: "PRESENT", inTime: "09:05", outTime: "18:20", reason: "Forgot to punch, confirmed by the centre manager" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: "2025-01-06", status: "PRESENT", source: "MANUAL", workedMinutes: 555, late: false, manualReason: expect.stringContaining("Forgot") });
    expect(res.body.firstIn).toBe("2025-01-06T03:35:00.000Z");
    const log = await ctx.db.auditLog.findFirstOrThrow({ where: { action: "attendance.manual_set", "changes.employeeId": p.employeeId } });
    expect(log.changes).toMatchObject({ date: "2025-01-06", reason: expect.any(String) });
    const month = await ctx.http().get(api("/attendance/me?month=2025-01")).set(bearer(p.token));
    expect(month.body.summary).toMatchObject({ present: 1, absent: 26 });
  });

  it("a day with no times takes the policy's hours, and later punches do not overwrite it", async () => {
    const p = await person("c2");
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const res = await put(admin, p.employeeId, today, { status: "HALF_DAY", reason: "Left early for a medical appointment" });
    expect(res.body).toMatchObject({ status: "HALF_DAY", workedMinutes: 240, source: "MANUAL" });
    await punch(p.token, {});
    const view = await ctx.http().get(api("/attendance/me/today")).set(bearer(p.token));
    expect(view.body.day).toMatchObject({ status: "HALF_DAY", source: "MANUAL" });
    // reverting returns to what the punch says
    const cleared = await ctx.http().delete(api(`/attendance/employees/${p.employeeId}/days/${today}/manual`)).set(bearer(admin));
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ status: "PRESENT", source: "AUTO", open: true });
  });

  it("validates the request", async () => {
    const p = await person("c2");
    expect((await put(admin, p.employeeId, "2025-01-06", { status: "PRESENT" })).status).toBe(422); // reason missing
    expect((await put(admin, p.employeeId, "2025-01-06", { status: "PRESENT", inTime: "18:00", outTime: "09:00", reason: "x" })).status).toBe(422);
    expect((await put(admin, p.employeeId, "2025-01-06", { status: "ABSENT", inTime: "09:00", reason: "x" })).body.error.code).toBe("TIMES_NOT_ALLOWED");
    expect((await put(admin, p.employeeId, "2999-01-01", { status: "PRESENT", reason: "x" })).body.error.code).toBe("DATE_IN_FUTURE");
    expect((await put(admin, p.employeeId, "2023-01-02", { status: "PRESENT", reason: "x" })).body.error.code).toBe("BEFORE_JOINING");
    const notManual = await ctx.http().delete(api(`/attendance/employees/${p.employeeId}/days/2025-01-07/manual`)).set(bearer(admin));
    expect(notManual.body.error.code).toBe("NOT_MANUAL");
  });

  it("is limited to people whose attendance you manage", async () => {
    const p = await person("c2");
    const employee = await person("c2");
    expect((await put(employee.token, p.employeeId, "2025-01-06", { status: "PRESENT", reason: "self-serve" })).status).toBe(403);
    const c1Manager = await person("c1", { grants: [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }] });
    expect((await put(c1Manager.token, p.employeeId, "2025-01-06", { status: "PRESENT", reason: "other centre" })).status).toBe(404);
    const mine = await person("c1");
    expect((await put(c1Manager.token, mine.employeeId, "2025-01-06", { status: "PRESENT", reason: "my centre" })).status).toBe(200);
  });
});

describe("centre attendance settings", () => {
  it("are validated: both coordinates or neither, half day within full day, end after start", async () => {
    const base = { code: "ATT1", name: "Settings test", type: "HOSPITAL" };
    const post = (extra: Record<string, unknown>) => ctx.http().post(api("/centres")).set(bearer(admin)).send({ ...base, ...extra });
    expect((await post({ latitude: "12.9" })).body.error.code).toBe("GEOFENCE_INCOMPLETE");
    expect((await post({ latitude: "95", longitude: "77" })).status).toBe(422);
    expect((await post({ halfDayMinutes: 500, fullDayMinutes: 480 })).body.error.code).toBe("HALF_DAY_TOO_LONG");
    expect((await post({ workStart: "18:00", workEnd: "09:00" })).body.error.code).toBe("WORK_HOURS_INVALID");
    const ok = await post({ latitude: "12.9716", longitude: "77.5946", geofenceRadiusM: 150, weeklyOffs: "0,6" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ latitude: 12.9716, longitude: 77.5946, geofenceRadiusM: 150, weeklyOffs: [0, 6], workStart: "09:00", graceMinutes: 15 });
  });
});

describe("system roles follow the permission catalog", () => {
  it("adds newly offered permissions to existing roles without undoing an administrator's removals", async () => {
    const collection = ctx.db.role.model.collection;
    // A role as it was before attendance existed: no memory of what was offered.
    await collection.updateOne({ key: "EMPLOYEE", organizationId: ctx.orgId }, { $set: { permissions: ["employee:read"] }, $unset: { seededPermissions: "" } });
    await ensureSystemRoles(ctx.db, ctx.orgId);
    let role = await ctx.db.role.findFirstOrThrow({ where: { key: "EMPLOYEE" } });
    expect(role.permissions).toEqual(expect.arrayContaining(["attendance:punch", "employee:read", "holiday:read", "leave:apply"]));
    // The administrator removes one on purpose; a later sync must not bring it back.
    await ctx.db.role.update({ where: { id: role.id }, data: { permissions: ["employee:read"] } });
    await ensureSystemRoles(ctx.db, ctx.orgId);
    role = await ctx.db.role.findFirstOrThrow({ where: { key: "EMPLOYEE" } });
    expect(role.permissions).toEqual(["employee:read"]);
  });
});
