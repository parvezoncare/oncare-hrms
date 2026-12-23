import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test.describe.configure({ mode: "serial" });

async function openAsAdmin(page: Page, path: string) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

async function addDepartment(page: Page, centre: string, code: string, name: string, parent?: string) {
  await page.getByRole("button", { name: "Add department" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: centre });
  await dialog.getByLabel("Code", { exact: true }).fill(code);
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  if (parent) await dialog.getByLabel("Parent department").selectOption({ label: parent });
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
}

test("company profile holds Oncare's statutory identity (no legal-entity setup needed)", async ({ page }) => {
  await openAsAdmin(page, "/organization");
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Legal entities")).toHaveCount(0);
  await page.getByLabel("Company name").fill("Oncare");
  await page.getByLabel("Registered name").fill("Oncare Cancer Care Private Limited");
  await page.getByLabel("PAN", { exact: true }).fill("12345");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Invalid PAN format")).toBeVisible();
  await page.getByLabel("PAN", { exact: true }).fill("abcde1234f");
  await page.getByLabel("City", { exact: true }).fill("New Delhi");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Company profile saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("PAN", { exact: true })).toHaveValue("ABCDE1234F");
  await expect(page.getByLabel("Company name")).toHaveValue("Oncare");
});
test("create the head office and hospitals, and reject a duplicate code", async ({ page }) => {
  await openAsAdmin(page, "/organization/centres");
  for (const [code, name, type] of [
    ["HO", "Oncare Head Office", "Head office"],
    ["BLR", "Bengaluru", "Hospital"],
    ["PUN", "Pune", "Hospital"],
  ] as const) {
    await page.getByRole("button", { name: "Add centre" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Code", { exact: true }).fill(code);
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Type").selectOption({ label: type });
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toBeHidden();
    const row = page.getByRole("row", { name: new RegExp(name) });
    await expect(row).toContainText(type);
  }
  await page.getByRole("button", { name: "Add centre" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Code", { exact: true }).fill("blr");
  await dialog.getByLabel("Name", { exact: true }).fill("Duplicate");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This code is already in use")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("departments are per centre: the same code works in two centres, parents stay inside a centre", async ({ page }) => {
  await openAsAdmin(page, "/organization/departments");
  await addDepartment(page, "Oncare Head Office", "HR", "Human Resources");
  await addDepartment(page, "Oncare Head Office", "TECH", "Tech");
  await addDepartment(page, "Bengaluru", "HR", "Human Resources");
  await addDepartment(page, "Bengaluru", "NUR", "Nursing");

  // the parent list only offers departments of the chosen centre
  await page.getByRole("button", { name: "Add department" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Parent department")).toBeDisabled();
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: "Oncare Head Office" });
  await expect(dialog.getByLabel("Parent department")).toBeEnabled();
  await expect(dialog.getByLabel("Parent department").locator("option", { hasText: "Tech (TECH)" })).toHaveCount(1);
  await expect(dialog.getByLabel("Parent department").locator("option", { hasText: "Nursing" })).toHaveCount(0);
  await dialog.getByLabel("Code", { exact: true }).fill("PLAT");
  await dialog.getByLabel("Name", { exact: true }).fill("Platform");
  await dialog.getByLabel("Parent department").selectOption({ label: "Tech (TECH)" });
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Platform/ })).toContainText("Tech");

  // the list shows the centre, and can be filtered by it
  await expect(page.getByRole("row", { name: /Nursing/ })).toContainText("Bengaluru");
  await page.getByLabel("Filter by centre").selectOption({ label: "Bengaluru" });
  await expect(page.getByRole("row", { name: /Nursing/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Platform/ })).toHaveCount(0);
});

test("copy departments and posts from one centre to another", async ({ page }) => {
  await openAsAdmin(page, "/organization/designations");
  // a post needs a centre and a department first
  await page.getByRole("button", { name: "Add post" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Department", { exact: true })).toBeDisabled();
  await dialog.getByLabel("Centre", { exact: true }).selectOption({ label: "Bengaluru" });
  await dialog.getByLabel("Department", { exact: true }).selectOption({ label: "Nursing" });
  await dialog.getByLabel("Code", { exact: true }).fill("SN");
  await dialog.getByLabel("Title").fill("Staff Nurse");
  await dialog.getByLabel("Level").fill("1");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  const post = page.getByRole("row", { name: /Staff Nurse/ });
  await expect(post).toContainText("Nursing");
  await expect(post).toContainText("Bengaluru");

  await page.goto("/organization/departments");
  await page.getByRole("button", { name: "Copy from a centre" }).click();
  const copy = page.getByRole("dialog");
  await copy.getByLabel("Copy from").selectOption({ label: "Bengaluru" });
  await copy.getByLabel("Copy into").selectOption({ label: "Pune" });
  await copy.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText("Copied 2 departments and 1 post")).toBeVisible();

  await page.getByLabel("Filter by centre").selectOption({ label: "Pune" });
  await expect(page.getByRole("row", { name: /Nursing/ }).filter({ hasText: "Pune" })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /Human Resources/ }).filter({ hasText: "Pune" })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /Nursing/ }).filter({ hasText: "Bengaluru" })).toHaveCount(0);

  // running it again changes nothing
  await page.getByRole("button", { name: "Copy from a centre" }).click();
  await page.getByRole("dialog").getByLabel("Copy from").selectOption({ label: "Bengaluru" });
  await page.getByRole("dialog").getByLabel("Copy into").selectOption({ label: "Pune" });
  await page.getByRole("dialog").getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText(/Nothing to copy/)).toBeVisible();

  // posts were copied with their department
  await page.goto("/organization/designations");
  await page.getByLabel("Filter by centre").selectOption({ label: "Pune" });
  await expect(page.getByRole("row", { name: /Staff Nurse/ }).filter({ hasText: "Pune" })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /Staff Nurse/ }).filter({ hasText: "Bengaluru" })).toHaveCount(0);
});

test("edit keeps the code read-only; deactivate asks for confirmation and updates the list", async ({ page }) => {
  await openAsAdmin(page, "/organization/centres");
  await page.getByRole("row", { name: /Pune/ }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByLabel("Code", { exact: true })).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill("Pune Hub");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row", { name: /Pune Hub/ })).toBeVisible();

  await page.getByRole("row", { name: /Pune Hub/ }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await expect(page.getByRole("dialog")).toContainText("Deactivate this centre?");
  await page.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("row", { name: /Pune Hub/ })).toContainText("Inactive");
  await page.getByLabel("Filter by status").selectOption("true");
  await expect(page.getByRole("row", { name: /Pune Hub/ })).toHaveCount(0);
});

test("dashboard reflects the real setup state and its cards navigate", async ({ page }) => {
  await openAsAdmin(page, "/");
  const centres = page.getByRole("main").getByRole("link", { name: /\d+\s*Centres$/ });
  // Head office and Bengaluru are active; Pune was deactivated above.
  await expect(centres).toContainText("2");
  await expect(page.getByRole("main").getByRole("link", { name: /Add your centres/ }).getByLabel("Done")).toBeVisible();
  await centres.click();
  await page.waitForURL("**/organization/centres");
});

test("email card shows that no mail server is set up and the test button says so", async ({ page }) => {
  await openAsAdmin(page, "/organization");
  const card = page.getByText("Email", { exact: true }).first();
  await expect(card).toBeVisible();
  await expect(page.getByText("Not set up")).toBeVisible();
  await page.getByRole("button", { name: "Send test email" }).click();
  await expect(page.getByText(/Email is not set up yet/)).toBeVisible();
});
