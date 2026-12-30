import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test.describe.configure({ mode: "serial" });

async function openAsAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

async function pickEmployment(page: Page, centre: string, department: string, post: string) {
  await page.getByLabel("Centre", { exact: true }).selectOption({ label: centre });
  await expect(page.getByLabel("Department", { exact: true })).toBeEnabled();
  await page.getByLabel("Department", { exact: true }).selectOption({ label: department });
  await expect(page.getByLabel("Designation", { exact: true })).toBeEnabled();
  await page.getByLabel("Designation", { exact: true }).selectOption({ label: post });
}

test("posts for the head office exist before hiring there", async ({ page }) => {
  await openAsAdmin(page, "/organization/designations");
  await page.getByRole("button", { name: "Add post" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: "Oncare Head Office" });
  await dialog.getByLabel("Department", { exact: true }).selectOption({ label: "Human Resources" });
  await dialog.getByLabel("Code", { exact: true }).fill("HRM");
  await dialog.getByLabel("Title").fill("HR Manager");
  await dialog.getByLabel("Level").fill("5");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /HR Manager/ })).toContainText("Oncare Head Office");
});

test("an empty directory invites the first hire; mandatory details are enforced", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await expect(page.getByText("No employees yet")).toBeVisible();
  await page.getByRole("link", { name: "Add employee" }).first().click();
  await page.waitForURL("**/employees/new");

  await page.getByRole("button", { name: "Add employee" }).click();
  // employment type already defaults to Full time, so only the other mandatory fields complain
  await expect(page.getByText("Select a gender")).toBeVisible();
  await expect(page.getByText("Required").first()).toBeVisible();

  await page.getByLabel("First name").fill("Asha");
  await page.getByLabel("Last name").fill("Verma");
  await page.getByLabel("Gender", { exact: true }).selectOption("FEMALE");
  await page.getByLabel("Date of birth").fill("2015-01-01");
  await page.getByLabel("Mobile number").fill("12345");
  await page.getByLabel("Date of joining").fill("2025-06-01");
  await pickEmployment(page, "Bengaluru", "Nursing", "Staff Nurse");
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText("Employee must be at least 18 years old")).toBeVisible();
  await expect(page.getByText("Enter a valid 10-digit mobile number")).toBeVisible();
});

test("hire the first employee: code ONC001 is generated and payroll gaps are flagged", async ({ page }) => {
  await openAsAdmin(page, "/employees/new");
  await page.getByLabel("First name").fill("Asha");
  await page.getByLabel("Last name").fill("Verma");
  await page.getByLabel("Gender", { exact: true }).selectOption("FEMALE");
  await page.getByLabel("Date of birth").fill("1995-04-12");
  await page.getByLabel("Mobile number").fill("98765 43210");
  await page.getByLabel("Date of joining").fill("2025-06-01");
  await pickEmployment(page, "Bengaluru", "Nursing", "Staff Nurse");
  await page.getByRole("button", { name: "Add employee" }).click();

  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Asha Verma" })).toBeVisible();
  await expect(page.getByText("ONC001", { exact: true })).toBeVisible();
  await expect(page.getByText("Staff Nurse, Nursing · Bengaluru")).toBeVisible();
  await expect(page.locator("p[role=status]")).toContainText("PAN, Aadhaar, Bank account");
});

test("a second hire at the head office reports to the first; the next code is ONC002", async ({ page }) => {
  await openAsAdmin(page, "/employees/new");
  await page.getByLabel("First name").fill("Ravi");
  await page.getByLabel("Last name").fill("Kumar");
  await page.getByLabel("Gender", { exact: true }).selectOption("MALE");
  await page.getByLabel("Date of birth").fill("1990-09-30");
  await page.getByLabel("Mobile number").fill("9811122233");
  await page.getByLabel("Work email").fill("ravi.kumar@oncare.test");
  await page.getByLabel("Date of joining").fill("2025-07-01");
  await pickEmployment(page, "Oncare Head Office", "Human Resources", "HR Manager");
  await page.getByLabel("Reporting manager").fill("Asha");
  await page.getByRole("option", { name: /Asha Verma/ }).click();
  await page.getByRole("button", { name: "Add employee" }).click();

  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await expect(page.getByText("ONC002", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Employment" }).click();
  await expect(page.getByRole("link", { name: /Asha Verma \(ONC001\)/ })).toBeVisible();
});

test("directory: search by code and filter by centre", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await expect(page.getByRole("row", { name: /Asha Verma/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Ravi Kumar/ })).toBeVisible();
  await page.getByLabel("Search employees").fill("ONC002");
  await expect(page.getByRole("row", { name: /Asha Verma/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Ravi Kumar/ })).toBeVisible();
  await page.getByLabel("Search employees").fill("");
  await page.getByLabel("Filter by centre").selectOption({ label: "Bengaluru" });
  await expect(page.getByRole("row", { name: /Ravi Kumar/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Asha Verma/ })).toBeVisible();
});

test("add PAN and bank details; they are validated, then shown in full to an administrator", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await page.getByRole("row", { name: /Asha Verma/ }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("PAN").fill("12345");
  await dialog.getByLabel("Account number").fill("123456789012");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByText("Invalid PAN format")).toBeVisible();
  await expect(dialog.getByText("Enter the account number and IFSC together")).toBeVisible();

  await dialog.getByLabel("PAN").fill("abcde1234f");
  await dialog.getByLabel("IFSC code").fill("sbin0001234");
  await dialog.getByLabel("Bank name").fill("State Bank of India");
  await dialog.getByLabel("Work email").fill("asha.verma@oncare.test");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("tab", { name: "Statutory & bank" }).click();
  await expect(page.getByText("ABCDE1234F")).toBeVisible();
  await expect(page.getByText("123456789012")).toBeVisible();
  await expect(page.getByText("SBIN0001234")).toBeVisible();
  await expect(page.locator("p[role=status]")).toContainText("Aadhaar");
});

test("transfer keeps the old terms in the history", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await page.getByRole("row", { name: /Ravi Kumar/ }).click();
  await page.getByRole("button", { name: "Transfer" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Effective from").fill("2026-01-01");
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: "Bengaluru" });
  await dialog.getByLabel("Department", { exact: true }).selectOption({ label: "Nursing" });
  await dialog.getByLabel("Designation", { exact: true }).selectOption({ label: "Staff Nurse" });
  await dialog.getByLabel("Reason").fill("Moved to hospital operations");
  await dialog.getByRole("button", { name: "Save new terms" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByText("Staff Nurse, Nursing · Bengaluru").first()).toBeVisible();
  await page.getByRole("tab", { name: "Employment" }).click();
  const history = page.getByRole("list").filter({ hasText: "present" });
  await expect(history).toContainText("Staff Nurse, Nursing · Bengaluru");
  await expect(history).toContainText("HR Manager, Human Resources · Oncare Head Office");
  await expect(history).toContainText("joined");
});

test("create a sign-in for an employee; with no mail server the temporary password is shown", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  await page.getByRole("row", { name: /Asha Verma/ }).click();
  await page.getByRole("button", { name: "Create sign-in" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Email is not set up on this server yet");
  await expect(dialog.getByTestId("temp-password")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Has sign-in")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create sign-in" })).toHaveCount(0);
});

test("archiving asks first, is refused while people report to the employee, and works otherwise", async ({ page }) => {
  await openAsAdmin(page, "/employees");
  // Ravi still reports to Asha, so the system refuses to archive her and says why.
  await page.getByRole("row", { name: /Asha Verma/ }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("dialog")).toContainText("Archive this employee?");
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/report to this person/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();

  // Ravi has nobody reporting to him.
  await page.goto("/employees");
  await page.getByRole("row", { name: /Ravi Kumar/ }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Employee archived")).toBeVisible();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("main").getByRole("link", { name: /\d+\s*Employees$/ })).toContainText("2");
});

test("forgot password page always answers the same way", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Work email").fill("nobody@oncare.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText("nobody@oncare.test")).toBeVisible();

  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "This link is incomplete" })).toBeVisible();
});
