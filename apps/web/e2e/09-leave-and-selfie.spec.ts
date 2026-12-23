import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const SITE = { latitude: 12.9716, longitude: 77.5946 };
const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + 330 * 60_000 + n * 86_400_000));
/** A Monday at least two weeks away, so it is never a weekly off. */
function nextMonday() {
  let n = 14;
  while (new Date(`${daysFromNow(n)}T00:00:00Z`).getUTCDay() !== 1) n++;
  return daysFromNow(n);
}

async function asAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}
async function asKavya(page: Page, path: string) {
  await signIn(page, KAVYA.email, KAVYA.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR publishes a holiday for the whole company", async ({ page }) => {
  await asAdmin(page, "/holidays");
  await page.getByRole("button", { name: "Add holiday" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("E2E founders day");
  await dialog.getByLabel("Date").fill(daysFromNow(60));
  await dialog.getByRole("button", { name: "Add holiday" }).click();
  await expect(dialog).toBeHidden();
  // It lands in the year of that date, which is this year unless the test runs in the last two months.
  const year = Number(daysFromNow(60).slice(0, 4));
  if (year !== new Date().getFullYear()) await page.getByRole("button", { name: "Next year" }).click();
  await expect(page.getByText("E2E founders day")).toBeVisible();
});

test("an employee applies for leave and sees it waiting", async ({ page }) => {
  await asKavya(page, "/leave");
  await expect(page.getByRole("heading", { name: "My leave" })).toBeVisible();
  await expect(page.getByLabel("Leave balances").getByText("Casual leave")).toBeVisible();
  await page.getByRole("button", { name: "Apply for leave" }).click();
  const dialog = page.getByRole("dialog");
  const day = nextMonday();
  await dialog.getByLabel("Leave type").selectOption({ label: "Casual leave" });
  await dialog.getByLabel("From").fill(day);
  await dialog.getByLabel("To").fill(day);
  await dialog.getByLabel("Reason").fill("Family function");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: /Waiting/ });
  await expect(row).toContainText("1 working day");
  await signOut(page);
});

test("a correction request for yesterday goes to the same inbox", async ({ page }) => {
  await asKavya(page, "/attendance");
  await page.getByRole("button", { name: "Request a correction" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Date").fill(daysFromNow(-1));
  await dialog.getByLabel("In time").fill("09:00");
  await dialog.getByLabel("Out time").fill("18:00");
  await dialog.getByLabel("Reason").fill("Forgot to punch on a busy day");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("My correction requests")).toBeVisible();
  await expect(page.getByText("Forgot to punch on a busy day").first()).toBeVisible();
  await signOut(page);
});

test("HR approves the leave and rejects nothing without a reason", async ({ page }) => {
  await asAdmin(page, "/approvals");
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
  const leave = page.getByRole("row", { name: /Casual leave/ }).filter({ hasText: "Kavya Rao" });
  await expect(leave).toContainText("Family function");
  const fix = page.getByRole("row", { name: /Attendance correction/ }).filter({ hasText: "Kavya Rao" });
  await expect(fix).toBeVisible();

  // a rejection must say why
  await fix.getByRole("button", { name: /^Reject/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog.getByText("Say why you are rejecting it")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await leave.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("row", { name: /Casual leave/ })).toHaveCount(0);

  await fix.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("row", { name: /Attendance correction/ })).toHaveCount(0);
  await expect(page.getByText("Nothing is waiting for you")).toBeVisible();

  await page.getByRole("button", { name: "Approved" }).click();
  await expect(page.getByRole("row", { name: /Casual leave/ })).toBeVisible();
});

test("the employee sees the decisions, and the corrected day on the calendar", async ({ page }) => {
  await asKavya(page, "/leave");
  await expect(page.getByRole("row", { name: /Approved/ })).toContainText("Casual leave");
  await page.goto("/attendance");
  await expect(page.getByRole("listitem").filter({ hasText: "Forgot to punch on a busy day" })).toContainText("Approved");
});

test("with a selfie required, punching out opens the camera and HR can see the photo", async ({ page, context }) => {
  // HR turns the requirement on for the centre.
  await asAdmin(page, "/organization/centres");
  await page.getByRole("row", { name: /Bengaluru/ }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Selfie with each punch").selectOption("true");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await signOut(page);

  await context.grantPermissions(["geolocation", "camera"]);
  await context.setGeolocation({ ...SITE, accuracy: 10 });
  await asKavya(page, "/");
  await page.getByRole("button", { name: "Punch out" }).click();
  const camera = page.getByRole("dialog");
  await expect(camera.getByText("Selfie to punch out")).toBeVisible();
  await expect(camera.getByRole("button", { name: /Take photo and punch/ })).toBeEnabled({ timeout: 15_000 });
  await camera.getByRole("button", { name: /Take photo and punch/ }).click();
  await expect(page.getByRole("button", { name: "Punch in" })).toBeVisible();
  await signOut(page);

  await asAdmin(page, "/attendance/team");
  await page.getByLabel("Search people").fill("Kavya");
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  const photo = page.getByRole("dialog").getByRole("img", { name: /Selfie at/ }).first();
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
});
