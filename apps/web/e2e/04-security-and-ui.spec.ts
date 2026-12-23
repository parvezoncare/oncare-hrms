import { expect, test } from "@playwright/test";
import { E2E_ADMIN, formAlert, signIn, signOut, totp } from "./support";

test.describe.configure({ mode: "serial" });

test("two-step verification: enrol from the UI, then sign in with a code", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/account/security");

  await page.getByRole("button", { name: "Set up" }).click();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  await page.getByText("Can’t scan? Enter the key manually").click();
  const secret = (await page.locator("code.select-all").last().textContent())!.trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);

  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("The code is incorrect or has expired")).toBeVisible();
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-step verification is on")).toBeVisible();

  await signOut(page);
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await expect(page.getByRole("heading", { name: "Two-step verification" })).toBeVisible();

  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(formAlert(page)).toContainText(/incorrect or has expired/);

  // the enrolment code is consumed, so use the next time step
  await page.getByLabel("Verification code").fill(totp(secret, Date.now() + 30_000));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.waitForURL((u) => u.pathname === "/");

  // Turning it off needs a code from a newer time step than the one just used to sign in, so wait
  // for the authenticator to roll over, exactly as a real user would.
  await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 1_000);
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Turn off" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await dlg.getByLabel("6-digit code").fill(totp(secret, Date.now() + 30_000));
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Two-step verification turned off")).toBeVisible();
});

test("sessions: a second device appears and can be ended remotely", async ({ page, browser }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");

  const other = await browser.newContext();
  const phone = await other.newPage();
  await signIn(phone, E2E_ADMIN.email, E2E_ADMIN.password);
  await phone.waitForURL((u) => u.pathname === "/");

  await page.goto("/account/security");
  await expect(page.getByText("This device")).toBeVisible();
  await page.getByRole("button", { name: "Sign out others" }).click();
  await expect(page.getByText(/Signed out of \d+ other session/)).toBeVisible();

  await phone.goto("/organization");
  await phone.waitForURL(/\/login/);
  await other.close();
});

test("command palette: Ctrl+K opens, filters pages and navigates by keyboard", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible(); // shell is mounted and listening
  await page.keyboard.press("Control+k");
  const input = page.getByPlaceholder("Search pages and actions…");
  await expect(input).toBeFocused();
  await input.fill("audit");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/admin/audit-log");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Audit log");
});

test("mobile layout: sidebar collapses into a drawer and the data table stays usable", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true });
  const page = await ctx.newPage();
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Centres" }).click();
  await page.waitForURL("**/organization/centres");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await expect(page.getByRole("row", { name: /Bengaluru/ })).toBeVisible();
  // no horizontal page scroll
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});

test("keyboard: skip link and focus-visible controls are reachable", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
});
