import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 1000 } });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

async function openKavya(page: Page) {
  await page.goto("/employees");
  await page.getByLabel("Search employees").fill("Kavya");
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await page.getByRole("tab", { name: "Background check" }).click();
}

test("an employee gives consent and fills a couple of checks; HR sees them waiting", async ({ page }) => {
  await as(page, KAVYA, "/employees");
  await openKavya(page);
  await expect(page.getByText("Waiting for the employee to give consent.")).toHaveCount(0);
  await page.getByRole("button", { name: "I consent to this verification" }).click();
  await expect(page.getByText("The 13 checks")).toBeVisible();

  const panRow = page.getByRole("listitem").filter({ hasText: "PAN Card" });
  await panRow.getByRole("button", { name: "Fill" }).click();
  const panDialog = page.getByRole("dialog");
  await panDialog.getByLabel("Details").fill("ABCPR1234F");
  await panDialog.getByLabel("File").setInputFiles({ name: "pan.pdf", mimeType: "application/pdf", buffer: PDF });
  await panDialog.getByRole("button", { name: "Save" }).click();
  await expect(panDialog).toBeHidden();
  await expect(panRow).toContainText("Waiting");

  const mobileRow = page.getByRole("listitem").filter({ hasText: "Personal Mobile" });
  await mobileRow.getByRole("button", { name: "Fill" }).click();
  const mobileDialog = page.getByRole("dialog");
  await mobileDialog.getByLabel("Details").fill("9876543210");
  await mobileDialog.getByRole("button", { name: "Save" }).click();
  await expect(mobileDialog).toBeHidden();
  await expect(mobileRow).toContainText("Waiting");

  const policeRow = page.getByRole("listitem").filter({ hasText: "Police Verification" });
  await policeRow.getByRole("button", { name: "Fill" }).click();
  const policeDialog = page.getByRole("dialog");
  await policeDialog.getByLabel("Not applicable to me").check();
  await policeDialog.getByRole("button", { name: "Save" }).click();
  await expect(policeDialog).toBeHidden();
  await expect(policeRow).toContainText("Marked not applicable");
});

test("HR verifies one check, rejects another, and the dashboard reflects it", async ({ page }) => {
  await as(page, E2E_ADMIN, "/employees");
  await openKavya(page);
  const mobileRow = page.getByRole("listitem").filter({ hasText: "Personal Mobile" });
  await mobileRow.getByRole("button", { name: "Verify Personal Mobile" }).click();
  await expect(mobileRow).toContainText("Verified");

  const panRow = page.getByRole("listitem").filter({ hasText: "PAN Card" });
  await panRow.getByRole("button", { name: "Reject PAN Card" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What is wrong with it?").fill("The scan is blurry, please retake it.");
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toBeHidden();
  await expect(panRow).toContainText("Rejected");
  await expect(panRow).toContainText("The scan is blurry");

  await page.goto("/bgv");
  await expect(page.getByRole("heading", { name: "Background verification" })).toBeVisible();
  await page.getByLabel("Status").selectOption("NEEDS_CORRECTION");
  await expect(page.getByRole("link", { name: "Kavya Rao" })).toBeVisible();
  await signOut(page);
});
