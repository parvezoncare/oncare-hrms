import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test.describe.configure({ mode: "serial" });
// The policy form has more fields than most dialogs; a taller viewport keeps its footer in view.
test.use({ viewport: { width: 1280, height: 1000 } });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR writes and publishes a mandatory policy", async ({ page }) => {
  await as(page, E2E_ADMIN, "/policies");
  await expect(page.getByRole("heading", { name: "Policies", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "New policy" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Code of Conduct");
  await dialog.getByLabel("Version").fill("v1");
  await dialog.getByLabel("Summary").fill("Integrity, respect and patient care.");
  await dialog.getByLabel("Content").fill("Be honest. Be respectful. Keep patient information confidential.");
  await dialog.getByLabel("Published").selectOption("true");
  await dialog.getByRole("button", { name: "Create policy" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Code of Conduct", exact: true })).toBeVisible();
});

test("an employee sees it pending, reads it, and accepts it", async ({ page }) => {
  await as(page, KAVYA, "/policies");
  await expect(page.getByText("mandatory policy to read and accept")).toBeVisible();
  await page.getByRole("button", { name: "Code of Conduct", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Be honest.")).toBeVisible();
  await dialog.getByRole("button", { name: "I have read and understood this. Accept." }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("mandatory policy to read and accept")).toHaveCount(0);
});

test("HR sees who has accepted it", async ({ page }) => {
  await as(page, E2E_ADMIN, "/policies");
  await page.getByRole("button", { name: /Acceptance status/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/of \d+ active employees have accepted/)).toBeVisible();
});

test("a new version resets acceptance", async ({ page }) => {
  await as(page, E2E_ADMIN, "/policies");
  await page.getByRole("button", { name: "Edit Code of Conduct" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Version").fill("v2");
  await dialog.getByLabel("Content").fill("Be honest. Be respectful. Keep patient information confidential. Report concerns to HR.");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();

  await as(page, KAVYA, "/policies");
  await expect(page.getByText("mandatory policy to read and accept")).toBeVisible();
});
