/**
 * Renders every email template to HTML files you can open in a browser: `pnpm --filter @peopleos/api emails:preview`.
 * Files go to apps/api/email-previews/ (git-ignored). The embedded logo is inlined so the pages
 * look the same as the real message. Nothing is sent.
 */
import fs from "node:fs";
import path from "node:path";
import { inviteEmail, passwordChangedEmail, resetEmail, testEmail } from "../src/email/templates";

const logo = fs.readFileSync(path.resolve(__dirname, "../assets/oncare-logo.png")).toString("base64");
const out = path.resolve(__dirname, "../email-previews");
fs.mkdirSync(out, { recursive: true });

const samples = {
  "1-invitation": inviteEmail({ to: "asha.verma@oncarecancer.com", name: "Asha Verma", link: "https://hrms.oncarecancer.com/reset-password?token=Zk3x9Qm2VbT7pLw0RnYc1HdFgA8sEuJi", hours: 72 }),
  "2-reset-password": resetEmail({ to: "asha.verma@oncarecancer.com", name: "Asha Verma", link: "https://hrms.oncarecancer.com/reset-password?token=Zk3x9Qm2VbT7pLw0RnYc1HdFgA8sEuJi", minutes: 30 }),
  "3-password-changed": passwordChangedEmail({ to: "asha.verma@oncarecancer.com", name: "Asha Verma", when: "23 Dec 2026, 4:05 pm IST", how: "RESET" }),
  "4-test-email": testEmail({ to: "admin@oncarecancer.com", sentBy: "Kartik Shukla" }),
};

for (const [name, mail] of Object.entries(samples)) {
  fs.writeFileSync(path.join(out, `${name}.html`), mail.html.replace("cid:oncare-logo", `data:image/png;base64,${logo}`), "utf8");
  fs.writeFileSync(path.join(out, `${name}.txt`), `Subject: ${mail.subject}\nTo: ${mail.to}\n\n${mail.text}\n`, "utf8");
}
// eslint-disable-next-line no-console
console.log(`Wrote ${Object.keys(samples).length} previews to ${out}`);
