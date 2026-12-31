import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 1000 } });

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
let link = "";

async function asAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR sends a joining form and gets a private link", async ({ page }) => {
  await asAdmin(page, "/joining");
  await expect(page.getByRole("heading", { name: "New joiners", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Send joining form" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Full name").fill("Divya Menon");
  await dialog.getByLabel("Personal email").fill("divya.menon@example.com");
  await dialog.getByLabel("Joining date").fill("2099-03-02");
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: "Oncare Head Office" });
  await expect(dialog.getByLabel("Department", { exact: true })).toBeEnabled();
  await dialog.getByLabel("Department", { exact: true }).selectOption({ label: "Human Resources" });
  await expect(dialog.getByLabel("Designation", { exact: true })).toBeEnabled();
  await dialog.getByLabel("Designation", { exact: true }).selectOption({ label: "HR Manager" });
  await dialog.getByRole("button", { name: "Send form" }).click();
  const shown = page.getByRole("dialog").getByLabel("Private link");
  await expect(shown).toBeVisible();
  link = await shown.inputValue();
  expect(link).toMatch(/\/join\/[A-Za-z0-9_-]{20,}$/);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("row", { name: /Divya Menon/ })).toContainText("Waiting for the new joiner");
});

test("the new joiner fills the form and uploads documents without signing in", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto(new URL(link).pathname);
  await expect(page.getByRole("heading", { name: "Welcome, Divya" })).toBeVisible();

  // Submitting an empty form says what is missing.
  await page.getByRole("button", { name: "Submit to HR" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();

  await page.getByLabel("First name").fill("Divya");
  await page.getByLabel("Last name").fill("Menon");
  await page.getByLabel("Gender").selectOption("FEMALE");
  await page.getByLabel("Date of birth").fill("1996-08-12");
  await page.getByLabel("Mobile number").fill("9876501234");
  await page.getByLabel("Current address", { exact: true }).fill("45 Park Street, Kolkata");
  await page.getByLabel("Name", { exact: true }).fill("Anil Menon");
  await page.getByLabel("Relation").fill("Father");
  await page.getByLabel("Phone", { exact: true }).fill("9876501235");
  await page.getByLabel("PAN number").fill("ABCPM1234F");
  await page.getByLabel("Aadhaar number").fill("234567890124");
  await page.getByLabel("Bank name").fill("HDFC Bank");
  await page.getByLabel("Name on the bank account").fill("Divya Menon");
  await page.getByLabel("Account number").fill("123456789012");
  await page.getByLabel("IFSC code").fill("HDFC0001234");

  for (const label of ["Passport-size photo", "Aadhaar card", "PAN card", "Bank passbook or cancelled cheque", "Highest education certificate", "Signed offer letter"]) {
    const photo = label === "Passport-size photo";
    await page.getByLabel(`Choose a file for ${label}`).setInputFiles({ name: photo ? "me.png" : "doc.pdf", mimeType: photo ? "image/png" : "application/pdf", buffer: photo ? PNG : PDF });
    await expect(page.getByRole("listitem").filter({ hasText: label })).toContainText(photo ? "me.png" : "doc.pdf");
  }
  await page.getByRole("button", { name: "Submit to HR" }).click();
  await expect(page.getByRole("heading", { name: "Thank you, your form is with HR" })).toBeVisible();
  await ctx.close();
});

test("HR checks every document and creates the employee", async ({ page }) => {
  await asAdmin(page, "/joining");
  await page.getByRole("row", { name: /Divya Menon/ }).click();
  await page.waitForURL(/\/joining\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "Create employee" })).toBeDisabled();
  for (const label of ["Passport-size photo", "Aadhaar card", "PAN card", "Bank passbook or cancelled cheque", "Highest education certificate", "Signed offer letter"]) {
    const row = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Approve ${label}` }) });
    await row.getByRole("button", { name: `Approve ${label}` }).click();
    await expect(row).toContainText("Approved");
  }
  await expect(page.getByRole("button", { name: "Create employee" })).toBeEnabled();
  await page.getByRole("button", { name: "Create employee" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Official email").fill("divya.menon@oncarecancer.com");
  await dialog.getByRole("button", { name: "Create employee" }).click();
  await expect(page.getByRole("dialog").getByText(/ONC\d+/).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(/2 Mar,? 2099/);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Employee created").first()).toBeVisible();
});
