import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR starts an onboarding checklist for a new joiner and ticks a task", async ({ page }) => {
  await as(page, E2E_ADMIN, "/onboarding/templates");
  await expect(page.getByRole("heading", { name: "Onboarding checklists" })).toBeVisible();
  await expect(page.getByText("Standard onboarding").first()).toBeVisible();

  await page.goto("/onboarding/all");
  await page.getByRole("button", { name: "Start onboarding" }).first().click();
  const dialog = page.getByRole("dialog");
  // The person hired in the recruitment spec has not joined yet.
  const meera = await dialog.locator("option", { hasText: "Meera Nair" }).getAttribute("value");
  await dialog.getByLabel("Who is joining").selectOption(meera!);
  await dialog.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForURL(/\/onboarding\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Meera Nair" })).toBeVisible();
  await expect(page.getByText("0 of 10")).toBeVisible();
  await page.getByRole("checkbox", { name: "Mark done: Verify the documents received" }).click();
  await expect(page.getByText("1 of 10")).toBeVisible();
});

test("HR gives an asset to an employee, who confirms it, and HR takes it back", async ({ page }) => {
  await as(page, E2E_ADMIN, "/assets");
  await expect(page.getByRole("heading", { name: "Asset register" })).toBeVisible();
  await page.getByRole("button", { name: "Add asset" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("Name").fill("Dell Latitude 5440");
  await add.getByLabel("Serial number").fill("SN-E2E-1");
  await add.getByRole("button", { name: "Add asset" }).click();
  await page.waitForURL(/\/assets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Dell Latitude 5440" })).toBeVisible();
  const assetUrl = page.url();

  await page.getByRole("button", { name: "Give to someone" }).click();
  const give = page.getByRole("dialog");
  await give.getByLabel("Search for a person").fill("Kavya");
  await give.getByRole("option", { name: /Kavya Rao/ }).getByRole("button").click();
  await give.getByRole("button", { name: "Give asset" }).click();
  await expect(give).toBeHidden();
  await expect(page.getByText("In use").first()).toBeVisible();
  await expect(page.getByText("Waiting for them to confirm")).toBeVisible();
  await signOut(page);

  await as(page, KAVYA, "/assets/mine");
  await expect(page.getByRole("heading", { name: "My assets" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Assets" })).toContainText("Dell Latitude 5440");
  await page.getByRole("button", { name: "Confirm you received Dell Latitude 5440" }).click();
  await expect(page.getByText("Received", { exact: true })).toBeVisible();
  await signOut(page);

  await as(page, E2E_ADMIN, new URL(assetUrl).pathname);
  await expect(page.getByText("Received, confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Take back" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Take back" }).click();
  await expect(page.getByText("Available", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("list", { name: "History" })).toContainText("Kavya Rao");
});

test("an employee raises a ticket, support replies, and the employee closes it", async ({ page }) => {
  await as(page, KAVYA, "/helpdesk");
  await expect(page.getByRole("heading", { name: "My tickets" })).toBeVisible();
  await page.getByRole("button", { name: "Raise a ticket" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Subject").fill("Payslip question");
  await dialog.getByLabel("Details").fill("Why is my professional tax deducted twice?");
  await dialog.getByRole("button", { name: "Send ticket" }).click();
  await page.waitForURL(/\/helpdesk\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /^#1001 Payslip question$/ })).toBeVisible();
  await signOut(page);

  await as(page, E2E_ADMIN, "/helpdesk/queue");
  await expect(page.getByRole("heading", { name: "Ticket queue" })).toBeVisible();
  await page.getByRole("row", { name: /Payslip question/ }).click();
  await page.waitForURL(/\/helpdesk\/[0-9a-f-]{36}$/);
  await page.getByLabel("Your reply").fill("It is charged once. I will send you the breakup.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByRole("region", { name: "Conversation" })).toContainText("It is charged once");
  await expect(page.getByText("In progress").first()).toBeVisible();
  await page.getByLabel("Your reply").fill("Check the Feb slab before answering.");
  await page.getByLabel("Internal note").check();
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Internal note").first()).toBeVisible();
  await signOut(page);

  await as(page, KAVYA, "/helpdesk");
  await page.getByRole("row", { name: /Payslip question/ }).click();
  const thread = page.getByRole("region", { name: "Conversation" });
  await expect(thread).toContainText("It is charged once");
  await expect(thread).not.toContainText("Check the Feb slab");
  await page.getByRole("button", { name: "Close this ticket" }).click();
  await expect(page.getByText("Closed", { exact: true }).first()).toBeVisible();
});

test("HR opens a report and gets a spreadsheet link", async ({ page }) => {
  await as(page, E2E_ADMIN, "/reports");
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  const table = page.getByRole("table", { name: "Headcount" });
  await expect(table).toBeVisible();
  await expect(table).toContainText("Bengaluru");
  await expect(page.getByRole("link", { name: /Download spreadsheet/ })).toHaveAttribute("href", /\/reports\/headcount\?format=csv/);
  await page.getByRole("button", { name: /Joiners and leavers/ }).click();
  await expect(page.getByRole("table", { name: "Joiners and leavers" })).toBeVisible();
  await page.getByRole("button", { name: /Helpdesk/ }).click();
  await expect(page.getByRole("table", { name: "Helpdesk" })).toContainText("HR question");
});
