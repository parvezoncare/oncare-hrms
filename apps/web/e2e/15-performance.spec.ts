import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };
const CYCLE = "E2E annual review";

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("HR creates a review cycle and starts it", async ({ page }) => {
  await as(page, E2E_ADMIN, "/performance/cycles");
  await expect(page.getByRole("heading", { name: "Review cycles" })).toBeVisible();
  await page.getByRole("button", { name: "New cycle" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(CYCLE);
  await dialog.getByLabel("Period starts").fill("2025-04-01");
  await dialog.getByLabel("Period ends").fill("2026-03-31");
  await dialog.getByRole("button", { name: "Create cycle" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: new RegExp(CYCLE) });
  await expect(row).toContainText("Not started");
  await row.getByRole("button", { name: `Start ${CYCLE}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start cycle" }).click();
  await expect(page.getByText("Cycle started")).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(CYCLE) })).toContainText("Running");
  await signOut(page);
});

test("an employee sets weighted goals and submits a self review", async ({ page }) => {
  await as(page, KAVYA, "/performance");
  await expect(page.getByRole("heading", { name: "My reviews" })).toBeVisible();
  await page.getByRole("list", { name: "Reviews" }).getByRole("link", { name: new RegExp(CYCLE) }).click();
  await expect(page.getByRole("heading", { name: `Kavya Rao: ${CYCLE}` })).toBeVisible();

  const addGoal = async (title: string, weight: string) => {
    await page.getByRole("button", { name: "Add a goal" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Goal", { exact: true }).fill(title);
    await dialog.getByLabel("Weight (%)").fill(weight);
    await dialog.getByRole("button", { name: "Add goal" }).click();
    await expect(dialog).toBeHidden();
  };
  await addGoal("Reduce patient waiting time", "60");
  await addGoal("Train two new nurses", "30");

  // 90% is not enough to submit.
  await page.getByLabel("Your rating for Reduce patient waiting time").selectOption("4");
  await page.getByLabel("Your rating for Train two new nurses").selectOption("4");
  await page.getByRole("button", { name: "Submit self review" }).click();
  await expect(page.getByText("must add up to 100%").first()).toBeVisible();

  await page.getByRole("button", { name: "Edit goal Train two new nurses" }).click();
  await page.getByRole("dialog").getByLabel("Weight (%)").fill("40");
  await page.getByRole("dialog").getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("Weights add up to 100% of 100%.")).toBeVisible();
  await page.getByLabel("Your rating for Reduce patient waiting time").selectOption("4");
  await page.getByLabel("Your rating for Train two new nurses").selectOption("3");
  await page.getByRole("button", { name: "Submit self review" }).click();
  await expect(page.getByText("Your self review is with your manager.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a goal" })).toHaveCount(0);
  await signOut(page);
});

test("HR reviews it, releases results, and the employee sees the outcome", async ({ page }) => {
  await as(page, E2E_ADMIN, "/performance/cycles");
  await page.getByRole("row", { name: new RegExp(CYCLE) }).getByText(CYCLE).click();
  await page.waitForURL(/\/performance\/cycles\/[0-9a-f-]{36}$/);
  await page.getByLabel("Search people").fill("Kavya");
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  await page.waitForURL(/\/performance\/reviews\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Self rating:").first()).toBeVisible();

  await page.getByLabel("Your rating for Reduce patient waiting time").selectOption("5");
  await page.getByLabel("Your rating for Train two new nurses").selectOption("3");
  await page.getByLabel("Overall rating").selectOption("4");
  await page.getByLabel("Overall comment").fill("A steady year with good results on waiting time.");
  await page.getByRole("button", { name: "Submit review" }).click();
  // 5 at 60% and 3 at 40%
  await expect(page.getByText("Completed").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Result" })).toBeVisible();
  await expect(page.getByText("4.20").first()).toBeVisible();

  await page.goto("/performance/cycles");
  await page.getByRole("button", { name: `Release results of ${CYCLE}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release results" }).click();
  await expect(page.getByText("Results released").first()).toBeVisible();
  await signOut(page);

  await as(page, KAVYA, "/performance");
  await page.getByRole("list", { name: "Reviews" }).getByRole("link", { name: new RegExp(CYCLE) }).click();
  await expect(page.getByText("4.20").first()).toBeVisible();
  await expect(page.getByText("A steady year with good results on waiting time.")).toBeVisible();
  await expect(page.getByText("Manager rating:").first()).toBeVisible();
});
