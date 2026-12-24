import { expect, test } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test("the org chart shows people by reporting line, can be limited to one centre, and opens a person", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.getByRole("link", { name: "Org chart" }).click();
  await page.waitForURL("**/employees/chart");
  await expect(page.getByRole("heading", { name: "Org chart" })).toBeVisible();
  const chart = page.getByRole("tree", { name: "Organisation chart" });
  // People imported in the previous spec have no manager, so they sit directly under the company.
  await expect(chart.getByRole("treeitem", { name: /Kavya Rao/ })).toBeVisible();
  await expect(chart.getByRole("treeitem", { name: /Imran Khan/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fit to screen" })).toBeVisible();

  await page.getByLabel("Filter by centre").selectOption({ label: "Oncare Head Office" });
  await expect(chart.getByRole("treeitem", { name: /Kavya Rao/ })).toHaveCount(0);
  await page.getByLabel("Filter by centre").selectOption({ label: "Bengaluru" });
  await expect(chart.getByRole("treeitem", { name: /Kavya Rao/ })).toBeVisible();

  // Finding a person lights up their reporting line.
  await page.getByLabel("Find a person").fill("Imran");
  await page.getByRole("listbox", { name: "People found" }).getByRole("button", { name: /Imran Khan/ }).click();
  await expect(chart.getByRole("treeitem", { name: /Imran Khan/ })).toHaveAttribute("data-state", "chain");
  await expect(chart.getByRole("treeitem", { name: /Kavya Rao/ })).toHaveAttribute("data-state", "dim");
  await page.getByRole("button", { name: "Clear search" }).click();

  // Clicking a card opens a details panel with a link to the profile.
  await chart.getByRole("treeitem", { name: /Kavya Rao/ }).click();
  const panel = page.getByRole("complementary", { name: /Kavya Rao, details/ });
  await expect(panel).toBeVisible();
  await panel.getByRole("link", { name: "View profile" }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Kavya Rao" })).toBeVisible();
});

test("the directory view is a plain list of the same reporting lines", async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/employees/chart");
  await page.getByRole("button", { name: "directory", exact: true }).click();
  const tree = page.getByRole("tree", { name: "Reporting structure" });
  await expect(tree.getByRole("link", { name: "Kavya Rao" })).toBeVisible();
  await expect(tree.getByRole("link", { name: "Imran Khan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Expand all" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse all" })).toBeVisible();
  await tree.getByRole("link", { name: "Kavya Rao" }).click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}$/);
});