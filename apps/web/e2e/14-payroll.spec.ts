import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("finance sets a salary from a monthly gross", async ({ page }) => {
  await as(page, E2E_ADMIN, "/payroll/salaries");
  await expect(page.getByRole("heading", { name: "Salaries" })).toBeVisible();
  await page.getByLabel("Search people").fill("Kavya");
  await page.getByRole("button", { name: "Set salary for Kavya Rao" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Starts on").fill("2025-06-01");
  await dialog.getByLabel("Fill from monthly gross").fill("35000");
  await dialog.getByRole("button", { name: "Fill" }).click();
  await expect(dialog.getByLabel("Basic (₹)")).toHaveValue("17500");
  await expect(dialog.getByText("₹35,000.00")).toBeVisible();
  await dialog.getByRole("button", { name: "Save salary" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Kavya Rao/ })).toContainText("₹35,000.00");
});

test("a month is calculated, adjusted by hand and made final", async ({ page }) => {
  await as(page, E2E_ADMIN, "/payroll/runs");
  await page.getByRole("button", { name: "Start payroll" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Calculate" }).click();
  await page.waitForURL(/\/payroll\/runs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /^Payroll for \w+ \d{4}$/ })).toBeVisible();
  await expect(page.getByText("Not in this payroll")).toBeVisible();
  const row = page.getByRole("row", { name: /Kavya Rao/ });
  await expect(row).toBeVisible();

  // Attendance in the test database is empty, so the days not paid are set by hand.
  await row.getByRole("button", { name: "Adjust payslip of Kavya Rao" }).click();
  const adjust = page.getByRole("dialog");
  await adjust.getByLabel("Days not paid").fill("0");
  await adjust.getByRole("button", { name: "Add a line" }).click();
  await adjust.getByLabel("Adjustment 1 label").fill("Festival bonus");
  await adjust.getByLabel("Adjustment 1 amount").fill("1000");
  await adjust.getByRole("button", { name: "Save" }).click();
  await expect(adjust).toBeHidden();
  // 35,000 + 1,000 bonus - 1,800 provident fund - 200 professional tax
  await expect(page.getByRole("row", { name: /Kavya Rao/ })).toContainText("₹34,000.00");

  await page.getByRole("button", { name: "Make final" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Make final" }).click();
  await expect(page.getByText(/is final\. Payslips are out/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Recalculate" })).toHaveCount(0);
  await signOut(page);
});

test("the employee reads the payslip", async ({ page }) => {
  await as(page, KAVYA, "/payroll");
  await expect(page.getByRole("heading", { name: "My payslips" })).toBeVisible();
  await page.getByRole("list", { name: "Payslips" }).getByRole("link").first().click();
  const slip = page.getByRole("article", { name: /^Payslip for/ });
  await expect(slip).toContainText("Provident fund (employee)");
  await expect(slip).toContainText("Professional tax");
  await expect(slip).toContainText("Festival bonus");
  await expect(slip).toContainText("₹34,000.00");
  // People without the payroll permission do not see the management pages.
  await page.goto("/payroll/salaries");
  await expect(page.getByText("You do not have permission")).toBeVisible();
});
