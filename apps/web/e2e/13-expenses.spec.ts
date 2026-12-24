import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR adds an expense category with a limit", async ({ page }) => {
  await as(page, E2E_ADMIN, "/admin/expense-categories");
  await expect(page.getByRole("heading", { name: "Expense categories" })).toBeVisible();
  // The standard set is created the first time anyone looks.
  await expect(page.getByRole("row", { name: /Travel/ })).toBeVisible();
  await page.getByRole("button", { name: "Add expense category" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Code").fill("TRAINING");
  await dialog.getByLabel("Name").fill("Training fees");
  await dialog.getByLabel("Most per claim (₹)").fill("25000");
  await dialog.getByRole("button", { name: /^(Add|Create|Save)/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Training fees/ })).toContainText("₹25,000");
});

test("an employee claims an expense with a receipt, and the limit is enforced", async ({ page }) => {
  await as(page, KAVYA, "/expenses");
  await expect(page.getByRole("heading", { name: "My expenses" })).toBeVisible();
  await page.getByRole("button", { name: "New claim" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Category").selectOption({ label: "Food and refreshments" });
  await dialog.getByLabel("Amount (₹)").fill("2500");
  await dialog.getByLabel("What was it for").fill("Team lunch at the centre");
  await dialog.getByLabel("Bill or receipt").setInputFiles({ name: "bill.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n") });
  await dialog.getByRole("button", { name: "Send claim" }).click();
  // Food is capped per claim, so this one is refused and the dialog stays open.
  await expect(page.getByText(/at most/).first()).toBeVisible();
  await dialog.getByLabel("Amount (₹)").fill("1250.50");
  await dialog.getByRole("button", { name: "Send claim" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: /Waiting/ });
  await expect(row).toContainText("Food and refreshments");
  await expect(row).toContainText("₹1,250.50");
  await expect(row.getByRole("link", { name: /Download receipt/ })).toBeVisible();
  await signOut(page);
});

test("an approver approves it and finance marks it paid", async ({ page }) => {
  await as(page, E2E_ADMIN, "/approvals");
  await page.getByLabel("Kind of request").selectOption("EXPENSE");
  const row = page.getByRole("row", { name: /Kavya Rao/ });
  await expect(row).toContainText("₹1,250.50");
  await row.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();

  await page.goto("/expenses/manage");
  await expect(page.getByRole("heading", { name: "Expense claims" })).toBeVisible();
  const waiting = page.getByRole("row", { name: /Kavya Rao/ });
  await expect(waiting).toContainText("₹1,250.50");
  await waiting.getByRole("button", { name: /Mark .* paid/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payment reference").fill("UTR-E2E-1");
  await dialog.getByRole("button", { name: "Mark as paid" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByRole("row", { name: /Kavya Rao/ })).toContainText("UTR-E2E-1");
});
