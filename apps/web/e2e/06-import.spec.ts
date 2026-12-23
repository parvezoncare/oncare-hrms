import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const HEADER = "firstName,lastName,gender,dateOfBirth,mobile,dateOfJoining,centreCode,departmentCode,postCode,workEmail";
const CSV = [
  HEADER,
  "Kavya,Rao,FEMALE,12/05/1993,9811111111,01/06/2025,Bengaluru,Nursing,Staff Nurse,kavya.rao@e2e.test",
  "Imran,Khan,MALE,1990-02-20,9822222222,2025-06-01,Bengaluru,Nursing,Staff Nurse,imran.khan@e2e.test",
  "Broken,Row,FEMALE,1990-02-20,123,2025-06-01,Bengaluru,Nursing,Staff Nurse,",
].join("\n");

async function openImport(page: Page) {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/employees");
  await page.getByRole("link", { name: "Import" }).click();
  await page.waitForURL("**/employees/import");
}

test("the template downloads and a file is checked before anything is saved", async ({ page }) => {
  await openImport(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download template/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);

  await page.getByLabel("Employee CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("2 of 3 rows are ready, 1 need fixing.")).toBeVisible();
  const problem = page.getByRole("row", { name: /Broken Row/ });
  await expect(problem).toContainText("mobile");
  await expect(problem).toContainText("Enter a valid 10-digit mobile number");

  // Preview saved nothing.
  await page.goto("/employees");
  await expect(page.getByText("Kavya Rao")).toHaveCount(0);
});

test("importing saves the valid rows with the next employee codes and skips the bad one", async ({ page }) => {
  await openImport(page);
  await page.getByLabel("Employee CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await page.getByRole("button", { name: "Import 2 employees" }).click();
  await expect(page.getByText("2 of 3 rows were saved, 1 were skipped.")).toBeVisible();
  await page.getByRole("link", { name: "See the employees" }).click();
  await page.waitForURL("**/employees");
  await page.getByLabel("Search employees").fill("Kavya");
  const row = page.getByRole("row", { name: /Kavya Rao/ });
  await expect(row).toContainText("Staff Nurse");
  await expect(row).toContainText("ONC-");
  await expect(page.getByText("Broken Row")).toHaveCount(0);
});

test("importing the same file again reports the duplicates instead of creating them", async ({ page }) => {
  await openImport(page);
  await page.getByLabel("Employee CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("0 of 3 rows are ready, 3 need fixing.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Kavya Rao/ })).toContainText("Another employee already has this work email");
  await expect(page.getByRole("button", { name: /^Import 0 employees$/ })).toBeDisabled();
});
