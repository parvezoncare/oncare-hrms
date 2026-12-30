import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const SITE = { latitude: 12.9716, longitude: 77.5946 };
const KAVYA = { email: "kavya.rao@e2e.test", newPassword: "Kavya-New-Passw0rd!x" };
let tempPassword = "";

async function openAsAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("a centre's location and punch radius are set in Organization", async ({ page }) => {
  await openAsAdmin(page, "/organization/centres");
  await page.getByRole("row", { name: /Bengaluru/ }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();

  // Half of a coordinate pair is refused.
  await page.getByLabel("Latitude").fill("12.9716");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter both latitude and longitude")).toBeVisible();

  await page.getByLabel("Longitude").fill("77.5946");
  await page.getByLabel("Weekly off").selectOption("none"); // so the roster below does not depend on the weekday the tests run
  await page.getByLabel("Punch radius (metres)").fill("100");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("HR gives an employee a sign-in", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await page.getByLabel("Search employees").fill("Kavya");
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  await page.getByRole("button", { name: "Create sign-in" }).click();
  const dialog = page.getByRole("dialog");
  tempPassword = (await dialog.getByTestId("temp-password").textContent())!.trim();
  expect(tempPassword.length).toBeGreaterThanOrEqual(12);
  await dialog.getByRole("button", { name: "Done" }).click();
});

test("an employee punches in only from inside the geofence, and cannot punch twice in a row", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await signIn(page, KAVYA.email, tempPassword);
  await page.waitForURL("**/change-password");
  await page.getByLabel("Temporary password").fill(tempPassword);
  await page.getByLabel("New password").fill(KAVYA.newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL((u) => u.pathname === "/");

  // The dashboard shows today's punch card, and the menu has her own attendance but not the roster.
  await expect(page.getByText(/^Today ·/)).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "My attendance" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Team attendance" })).toHaveCount(0);

  // About 1.1 km away: refused with the distance.
  await context.setGeolocation({ latitude: SITE.latitude + 0.01, longitude: SITE.longitude, accuracy: 10 });
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You can punch within 100 m" })).toBeVisible();

  // At the centre: accepted.
  await context.setGeolocation({ ...SITE, accuracy: 10 });
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByRole("button", { name: "Punch out" })).toBeVisible();
  await expect(page.getByText("Punched in").first()).toBeVisible();

  // The button locks right after a punch (two hours in real use; 30 seconds in the test setup).
  await expect(page.getByRole("button", { name: "Punch out" })).toBeDisabled();
  await expect(page.getByText(/Next punch opens in/)).toBeVisible();

  // My attendance shows today as present on the calendar.
  await page.goto("/attendance");
  await expect(page.getByRole("heading", { name: "My attendance" })).toBeVisible();
  const todayCell = page.getByRole("gridcell").filter({ hasText: /^\d+P$/ }).first();
  await expect(todayCell).toBeVisible();
  await signOut(page);
});

test("HR sees who is in today and corrects a day by hand with a reason", async ({ page }) => {
  await openAsAdmin(page, "/attendance/team");
  const row = page.getByRole("row", { name: /Kavya Rao/ });
  await expect(row).toContainText("Punched in");
  await page.getByLabel("Search people").fill("Imran");
  const imran = page.getByRole("row", { name: /Imran Khan/ });
  await expect(imran).toContainText("Not marked yet");
  await page.getByRole("button", { name: "Set attendance for Imran Khan" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Status").selectOption("HALF_DAY");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Required")).toBeVisible();
  await dialog.getByLabel("Reason").fill("Left early for a hospital visit");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(imran).toContainText("Half day");
  await expect(imran).toContainText("Set by HR");

  // The correction can be undone.
  await page.getByRole("button", { name: "Set attendance for Imran Khan" }).click();
  await page.getByRole("button", { name: "Use recorded punches" }).click();
  await expect(imran).toContainText("Not marked yet");
});
