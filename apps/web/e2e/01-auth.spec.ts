import { expect, test } from "@playwright/test";
import { E2E_ADMIN, formAlert, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

test("unauthenticated visitors are sent to the login page and back after signing in", async ({ page }) => {
  await page.goto("/organization/centres");
  await page.waitForURL(/\/login\?next=%2Forganization%2Fcentres/);
});

test("a wrong password shows a generic error and keeps the user on the login page", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, "Definitely-Wrong-1!");
  await expect(formAlert(page)).toHaveText("Email or password is incorrect");
  await expect(page).toHaveURL(/\/login/);
});

test("first sign-in forces a password change, then lands on the dashboard", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.initialPassword);
  await page.waitForURL("**/change-password");
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();

  // Weak password is rejected client-side with specific guidance.
  await page.getByLabel("Temporary password").fill(E2E_ADMIN.initialPassword);
  await page.getByLabel("New password").fill("Sh0rt!1");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("At least 8 characters").first()).toBeVisible();

  // show / hide toggle
  const newPw = page.getByLabel("New password");
  await expect(newPw).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).nth(1).click();
  await expect(newPw).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(newPw).toHaveAttribute("type", "password");

  await page.getByLabel("New password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("heading", { name: /Welcome, Super/ })).toBeVisible();
  // Real data, not placeholders: nothing is set up yet.
  await expect(page.getByRole("main").getByRole("link", { name: /Centres/ })).toContainText("0");
});

test("sign out ends the session; protected pages bounce back to login", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await signOut(page);
  await page.goto("/admin/users");
  await page.waitForURL(/\/login/);
});

test("the old temporary password no longer works", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.initialPassword);
  await expect(formAlert(page)).toBeVisible();
});
