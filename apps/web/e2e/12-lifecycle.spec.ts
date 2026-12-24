import { expect, test } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test("probation, exits and letters are reachable, and a letter is built from the employee's record", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");

  await page.getByRole("link", { name: "Probation" }).click();
  await page.waitForURL("**/employees/probation");
  await expect(page.getByRole("heading", { name: "Probation" })).toBeVisible();
  await expect(page.getByText("Nobody is due")).toBeVisible();

  await page.getByRole("link", { name: "Exits" }).click();
  await page.waitForURL("**/exits");
  await expect(page.getByRole("heading", { name: "Exits" })).toBeVisible();
  await page.getByRole("button", { name: "Start an exit" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Start exit" }).click();
  await expect(dialog.getByText("Choose who is leaving.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Reword a letter, then open one for an employee.
  await page.getByRole("link", { name: "Letter templates" }).click();
  await page.waitForURL("**/admin/letter-templates");
  const offer = page.getByLabel("Offer letter wording");
  await offer.fill("Dear {{employee_name}},\n\nWelcome to {{company_name}} as {{designation}}. We are glad to have you.\n\nHR");
  await page.getByRole("button", { name: "Save wording" }).first().click();
  await expect(page.getByText("Offer letter saved")).toBeVisible();

  await page.getByRole("link", { name: "Employees", exact: true }).click();
  await page.getByRole("row", { name: /Kavya Rao/ }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Letters" }).click();
  await page.getByRole("menuitem", { name: "Offer letter" }).click();
  const letter = page.getByRole("article", { name: "Offer letter" });
  await expect(letter).toContainText("Dear Kavya Rao,");
  await expect(letter).toContainText("Staff Nurse");
  await expect(letter).not.toContainText("{{");

  // Put the standard wording back so nothing else is affected.
  await page.goto("/admin/letter-templates");
  await page.getByRole("button", { name: "Back to standard wording" }).first().click();
  await expect(page.getByText("Offer letter is back to the standard wording")).toBeVisible();
});