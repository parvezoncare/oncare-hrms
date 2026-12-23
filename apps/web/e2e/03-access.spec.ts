import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, formAlert, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const MANAGER = { email: "manager@e2e.test", name: "Priya Manager", newPassword: "Mgr-Chosen-Passw0rd!9" };
let tempPassword = "";

async function adminOn(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("admin creates a centre-scoped manager and receives a one-time password", async ({ page }) => {
  await adminOn(page, "/admin/users");
  await page.getByRole("button", { name: "Add user" }).first().click();
  await page.getByLabel("Full name").fill(MANAGER.name);
  await page.getByLabel("Work email").fill(MANAGER.email);
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Centre Manager" });
  await expect(page.getByLabel("Applies to")).toHaveValue("CENTRE");
  // submitting without choosing a centre is blocked
  await page.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByRole("dialog").getByText("Choose a centre for each centre-scoped role.")).toBeVisible();
  await page.getByLabel("Centre", { exact: true }).selectOption({ label: "Bengaluru" });
  await page.getByRole("button", { name: "Create user" }).click();

  const pw = page.getByTestId("temp-password");
  await expect(pw).toBeVisible();
  tempPassword = (await pw.textContent())!.trim();
  expect(tempPassword.length).toBeGreaterThanOrEqual(12);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("row", { name: new RegExp(MANAGER.email) })).toContainText("Centre Manager");
  await expect(page.getByRole("row", { name: new RegExp(MANAGER.email) })).toContainText("BLR");
});

test("the manager must set a password, then sees only what their role allows", async ({ page }) => {
  await signIn(page, MANAGER.email, tempPassword);
  await page.waitForURL("**/change-password");
  await page.getByLabel("Temporary password").fill(tempPassword);
  await page.getByLabel("New password").fill(MANAGER.newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL((u) => u.pathname === "/");

  // navigation hides what they cannot use
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Centres" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Users" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Roles & permissions" })).toHaveCount(0);

  // cross-centre isolation: only Bengaluru is visible even though Pune also exists
  await nav.getByRole("link", { name: "Centres" }).click();
  await expect(page.getByRole("row", { name: /Bengaluru/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Pune/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Add centre/ })).toHaveCount(0);

  // departments are per centre: they see Bengaluru's, never the head office's
  await nav.getByRole("link", { name: "Departments" }).click();
  await expect(page.getByRole("row", { name: /Nursing/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Tech/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Add department/ })).toHaveCount(0);

  // typing the URL of an admin page does not bypass anything: the API refuses
  await page.goto("/admin/users");
  await expect(page.getByText("Couldn’t load this data")).toBeVisible();
  await page.goto("/admin/audit-log");
  await expect(page.getByText("Couldn’t load this data")).toBeVisible();
  await signOut(page);
});

test("admin widens access and the manager sees it on their next request", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const mgr = await ctx.newPage();
  await signIn(mgr, MANAGER.email, MANAGER.newPassword);
  await mgr.waitForURL((u) => u.pathname === "/");
  await mgr.goto("/organization/centres");
  await expect(mgr.getByRole("row", { name: /Pune/ })).toHaveCount(0);

  await adminOn(page, "/admin/users");
  await page.getByRole("button", { name: `Actions for ${MANAGER.name}` }).click();
  await page.getByRole("menuitem", { name: "Manage access" }).click();
  await page.getByLabel("Applies to").selectOption("ORGANIZATION");
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText(/Access updated/)).toBeVisible();

  await mgr.reload();
  await expect(mgr.getByRole("row", { name: /Pune/ })).toBeVisible();
  await expect(mgr.getByRole("row", { name: /Bengaluru/ })).toBeVisible();
  await ctx.close();
});

test("disabling a user signs them out immediately", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const mgr = await ctx.newPage();
  await signIn(mgr, MANAGER.email, MANAGER.newPassword);
  await mgr.waitForURL((u) => u.pathname === "/");

  await adminOn(page, "/admin/users");
  await page.getByRole("button", { name: `Actions for ${MANAGER.name}` }).click();
  await page.getByRole("menuitem", { name: "Disable account" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disable" }).click();
  await expect(page.getByRole("row", { name: new RegExp(MANAGER.email) })).toContainText("Disabled");

  await mgr.goto("/organization/centres");
  await mgr.waitForURL(/\/login/);
  await signIn(mgr, MANAGER.email, MANAGER.newPassword);
  await expect(formAlert(mgr)).toHaveText("Email or password is incorrect");
  await ctx.close();
});

test("audit log shows the administrative trail without secrets", async ({ page }) => {
  await adminOn(page, "/admin/audit-log");
  await expect(page.getByRole("row", { name: /user\.create/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /centre\.create/ }).first()).toBeVisible();
  await expect(page.getByRole("row", { name: /user\.disable/ })).toBeVisible();
  await page.getByRole("row", { name: /user\.create/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(MANAGER.email);
  await expect(dialog).not.toContainText(/argon2|temporaryPassword|passwordHash/i);
});

test("roles page lists built-in roles; Super Admin is read-only", async ({ page }) => {
  await adminOn(page, "/admin/roles");
  await expect(page.getByText("Centre Manager").first()).toBeVisible();
  await page.getByRole("button", { name: "View" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save permissions" })).toHaveCount(0);
});
