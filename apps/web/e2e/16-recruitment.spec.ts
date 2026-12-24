import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const KAVYA = { email: "kavya.rao@e2e.test", password: "Kavya-New-Passw0rd!x" };
const JOB = "Staff Nurse, ICU";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

async function as(page: Page, who: { email: string; password: string }, path: string) {
  await signIn(page, who.email, who.password);
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(path);
}

test("a recruiter opens a position and adds a candidate with a resume", async ({ page }) => {
  await as(page, E2E_ADMIN, "/recruitment");
  await expect(page.getByRole("heading", { name: "Job openings", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "New opening" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Job title").fill(JOB);
  await dialog.getByLabel("Positions").fill("1");
  await dialog.getByLabel("Centre").selectOption({ label: "Bengaluru" });
  await dialog.getByLabel("Department").selectOption({ label: "Nursing" });
  await dialog.getByLabel("Post").selectOption({ label: "Staff Nurse" });
  await dialog.getByRole("button", { name: "Create opening" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: new RegExp(JOB) });
  await expect(row).toContainText("0 of 1 filled");
  await row.getByText(JOB).click();
  await page.waitForURL(/\/recruitment\/jobs\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Add candidate" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("First name").fill("Meera");
  await add.getByLabel("Last name").fill("Nair");
  await add.getByLabel("Email").fill("meera.nair@example.com");
  await add.getByLabel("Mobile").fill("9876543210");
  await add.getByLabel("Resume").setInputFiles({ name: "meera-cv.pdf", mimeType: "application/pdf", buffer: PDF });
  await add.getByRole("button", { name: "Add candidate" }).click();
  await page.waitForURL(/\/recruitment\/candidates\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Meera Nair" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Download resume meera-cv.pdf/ })).toBeVisible();
});

test("they are interviewed, given an offer, and hired as an employee", async ({ page }) => {
  await as(page, E2E_ADMIN, "/recruitment");
  await page.getByRole("row", { name: new RegExp(JOB) }).getByText(JOB).click();
  await page.getByRole("link", { name: "Open Meera Nair" }).click();
  await expect(page.getByRole("heading", { name: "Meera Nair" })).toBeVisible();

  await page.getByRole("button", { name: "Schedule interview" }).first().click();
  const sched = page.getByRole("dialog");
  await sched.getByLabel("Round").fill("Technical round");
  await sched.getByLabel("Date and time").fill("2030-01-10T10:00");
  await sched.getByLabel("Search interviewers").fill("Kavya");
  await sched.getByRole("checkbox", { name: /Kavya Rao/ }).check();
  await sched.getByRole("button", { name: "Schedule" }).click();
  await expect(sched).toBeHidden();
  await expect(page.getByRole("list", { name: "Interviews" })).toContainText("Technical round");
  await expect(page.getByText("Interview", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Make an offer" }).click();
  const offer = page.getByRole("dialog");
  await offer.getByLabel("Pay offered (₹ a year)").fill("540000");
  await offer.getByLabel("Joining date").fill("2030-02-01");
  await offer.getByRole("button", { name: "Record offer" }).click();
  await expect(offer).toBeHidden();
  await expect(page.getByText("Waiting for an answer")).toBeVisible();
  await page.getByRole("button", { name: "Offer accepted" }).click();
  await expect(page.getByRole("button", { name: "Hire Meera" })).toBeVisible();

  await page.getByRole("button", { name: "Hire Meera" }).click();
  const hire = page.getByRole("dialog");
  await expect(hire.getByLabel("Joining date")).toHaveValue("2030-02-01");
  // The centre, department and post come from the opening.
  await expect(hire.getByLabel("Post")).not.toHaveValue("");
  await hire.getByRole("button", { name: "Hire", exact: true }).click();
  await expect(hire).toBeHidden();
  await expect(page.getByText(/Hired as/)).toContainText("Meera Nair (ONC");
  await signOut(page);
});

test("the interviewer gives feedback and sees it listed", async ({ page }) => {
  await as(page, KAVYA, "/recruitment/interviews");
  await expect(page.getByRole("heading", { name: "My interviews" })).toBeVisible();
  await expect(page.getByText("Waiting for your feedback (1)")).toBeVisible();
  await page.getByRole("button", { name: "Give feedback on Technical round" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Rating").selectOption("4");
  await dialog.getByLabel("Recommendation").selectOption("HIRE");
  await dialog.getByLabel("Comments").fill("Strong clinical knowledge and calm under pressure.");
  await dialog.getByRole("button", { name: "Submit feedback" }).click();
  await expect(dialog).toBeHidden();
  const list = page.getByRole("list", { name: "Feedback for Technical round" });
  await expect(list).toContainText("Strong clinical knowledge");
  await expect(page.getByText("Waiting for your feedback")).toHaveCount(0);

  // She can open the candidate, but not the pay details.
  await page.getByRole("link", { name: "Meera Nair" }).first().click();
  await expect(page.getByRole("heading", { name: "Meera Nair" })).toBeVisible();
  await expect(page.getByText("Expected pay")).toHaveCount(0);
});
