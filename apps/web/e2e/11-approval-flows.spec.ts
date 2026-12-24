import { expect, test } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test("an administrator builds a two-step approval flow, and the bell shows notifications", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");

  // The bell is in every page header.
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Approval flows" }).click();
  await page.waitForURL("**/admin/approval-flows");
  await expect(page.getByRole("heading", { name: "Approval flows" })).toBeVisible();
  await expect(page.getByText("Default: reporting manager only").first()).toBeVisible();

  const steps = page.getByRole("list", { name: "Approval steps for Leave requests" });
  await page.getByRole("button", { name: "Add a step" }).first().click();
  await expect(steps.getByText("Step 1")).toBeVisible();
  await steps.getByLabel("Step 1 approver").selectOption("MANAGER");
  await page.getByRole("button", { name: "Add a step" }).first().click();
  await steps.getByLabel("Step 2 approver").selectOption("ROLE");
  await steps.getByLabel("Step 2 role").selectOption({ label: "HR Admin" });
  await steps.getByLabel("Step 2 minimum").fill("3");
  await page.getByRole("button", { name: "Save flow" }).first().click();
  await expect(page.getByText("Leave requests: approval flow saved")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("list", { name: "Approval steps for Leave requests" }).getByText("Step 2")).toBeVisible();
  await expect(page.getByRole("list", { name: "Approval steps for Leave requests" }).getByLabel("Step 2 minimum")).toHaveValue("3");

  // Back to the default so later specs are not affected.
  await page.getByRole("button", { name: "Back to default" }).first().click();
  await expect(page.getByText("Default: reporting manager only").first()).toBeVisible();
});