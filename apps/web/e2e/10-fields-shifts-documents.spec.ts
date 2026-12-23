import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");

async function asAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

async function openKavya(page: Page) {
  await page.goto("/employees");
  await page.getByLabel("Search employees").fill("Kavya");
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
}

test("HR adds a custom field, fills it on an employee and sees it on the profile", async ({ page }) => {
  await asAdmin(page, "/admin/custom-fields");
  await page.getByRole("button", { name: /Add custom field/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Key").fill("council_reg_no");
  await dialog.getByLabel("Label").fill("Council registration number");
  await dialog.getByLabel("Section").fill("Registration");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Council registration number/ })).toContainText("Text");

  await openKavya(page);
  await page.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog");
  await edit.getByLabel("Council registration number").fill("KNC-20481");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText("Registration", { exact: true })).toBeVisible();
  await expect(page.getByText("KNC-20481")).toBeVisible();
});

test("HR creates a shift and plans one person's Monday on it", async ({ page }) => {
  await asAdmin(page, "/attendance/shifts");
  await page.getByRole("button", { name: /Add shift/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Code", { exact: true }).fill("EVE");
  await dialog.getByLabel("Name", { exact: true }).fill("Evening");
  await dialog.getByLabel("Starts (24-hour)").fill("14:00");
  await dialog.getByLabel("Ends (24-hour)").fill("22:00");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Evening/ })).toContainText("14:00 to 22:00");

  await page.goto("/attendance/roster");
  await page.getByLabel("Centre", { exact: true }).selectOption({ label: "Bengaluru" });
  await expect(page.getByRole("row", { name: /Kavya Rao/ })).toBeVisible();
  const monday = page.getByRole("row", { name: /Kavya Rao/ }).getByRole("combobox").nth(1);
  await monday.selectOption({ label: "Evening" });
  await expect(monday).toHaveValue(/^[0-9a-f-]{36}$/);
  await page.reload();
  await page.getByLabel("Centre", { exact: true }).selectOption({ label: "Bengaluru" });
  await expect(page.getByRole("row", { name: /Kavya Rao/ }).getByRole("combobox").nth(1)).toHaveValue(/^[0-9a-f-]{36}$/);
});

test("HR uploads a document for an employee and verifies it", async ({ page }) => {
  await asAdmin(page, "/employees");
  await openKavya(page);
  await page.getByRole("tab", { name: "Documents" }).click();
  await expect(page.getByText(/Still needed:/)).toBeVisible();
  await page.getByRole("button", { name: "Upload" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Kind of document").selectOption({ label: "PAN card" });
  await dialog.getByLabel("File").setInputFiles({ name: "pan.pdf", mimeType: "application/pdf", buffer: PDF });
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("listitem").filter({ hasText: "PAN card" });
  await expect(row).toContainText("Waiting for HR");
  await row.getByRole("button", { name: "Verify PAN card" }).click();
  await expect(row).toContainText("Verified");
  await expect(row).toContainText("Verified by");
});

test("the employee sees the verified document, and can upload and remove an unverified one", async ({ page }) => {
  await signIn(page, KAVYA.email, KAVYA.password);
  await page.waitForURL((u) => u.pathname === "/");
  await openKavya(page);
  await page.getByRole("tab", { name: "Documents" }).click();
  const pan = page.getByRole("listitem").filter({ hasText: "PAN card" });
  await expect(pan).toContainText("Verified");
  await expect(pan.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await expect(pan.getByRole("button", { name: /Verify/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Upload" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Kind of document").selectOption({ label: "Resume" });
  await dialog.getByLabel("File").setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: PDF });
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog).toBeHidden();
  const resume = page.getByRole("listitem").filter({ hasText: "Resume" });
  await expect(resume).toContainText("Waiting for HR");
  await expect(resume.getByRole("button", { name: /Verify/ })).toHaveCount(0);
  await resume.getByRole("button", { name: "Remove Resume" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(resume).toHaveCount(0);

  // a file that is not what it claims to be is refused with a clear message
  await page.getByRole("button", { name: "Upload" }).click();
  const again = page.getByRole("dialog");
  await again.getByLabel("Kind of document").selectOption({ label: "Resume" });
  await again.getByLabel("File").setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("this is plain text") });
  await again.getByRole("button", { name: "Upload" }).click();
  await expect(again.getByRole("alert")).toContainText("Upload a PDF, JPEG, PNG, WebP or Word");
  await again.getByRole("button", { name: "Cancel" }).click();
  await signOut(page);
});
