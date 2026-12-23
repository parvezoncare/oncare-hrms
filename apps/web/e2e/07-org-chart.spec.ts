import { expect, test } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test("the org chart lists people by reporting line and can be limited to one centre", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.getByRole("link", { name: "Org chart" }).click();
  await page.waitForURL("**/employees/chart");
  await expect(page.getByRole("heading", { name: "Org chart" })).toBeVisible();

  const tree = page.getByRole("tree", { name: "Reporting structure" });
  // People imported in the previous spec have no manager, so each starts a branch.
  await expect(tree.getByRole("link", { name: "Kavya Rao" })).toBeVisible();
  await expect(tree.getByRole("link", { name: "Imran Khan" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Expand all" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse all" })).toBeVisible();

  await page.getByLabel("Filter by centre").selectOption({ label: "Oncare Head Office" });
  await expect(tree.getByRole("link", { name: "Kavya Rao" })).toHaveCount(0);
  await page.getByLabel("Filter by centre").selectOption({ label: "Bengaluru" });
  await expect(tree.getByRole("link", { name: "Kavya Rao" })).toBeVisible();

  await tree.getByRole("link", { name: "Kavya Rao" }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Kavya Rao" })).toBeVisible();
});
