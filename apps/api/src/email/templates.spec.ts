import fs from "node:fs";
import path from "node:path";
import { LOGO_CID, inviteEmail, passwordChangedEmail, resetEmail, testEmail } from "./templates";

const link = "https://hrms.example/reset-password?token=abc123";

describe("email templates", () => {
  const all = () => [
    inviteEmail({ to: "a@b.co", name: "Asha Verma", link, hours: 72 }),
    resetEmail({ to: "a@b.co", name: "Asha Verma", link, minutes: 30 }),
    passwordChangedEmail({ to: "a@b.co", name: "Asha Verma", when: "23 Dec 2026, 4:05 pm IST", how: "RESET" }),
    testEmail({ to: "a@b.co", sentBy: "Admin" }),
  ];

  it("embed the logo by Content-ID and the logo file exists to attach", () => {
    for (const m of all()) expect(m.html).toContain(`cid:${LOGO_CID}`);
    expect(fs.existsSync(path.resolve(__dirname, "../../assets/oncare-logo.png"))).toBe(true);
  });

  it("always carry a plain-text version, a subject and Oncare branding", () => {
    for (const m of all()) {
      expect(m.subject.length).toBeGreaterThan(5);
      expect(m.text).toContain("Oncare");
      expect(m.html).toContain("Oncare Cancer Care Centre");
      expect(m.html).toContain('lang="en"');
    }
  });

  it("put the one-time link in both the button and the plain text, and state its lifetime", () => {
    const invite = inviteEmail({ to: "a@b.co", name: "Asha", link, hours: 72 });
    expect(invite.html).toContain(`href="${link}"`);
    expect(invite.text).toContain(link);
    expect(invite.text).toContain("72 hours");
    const reset = resetEmail({ to: "a@b.co", name: "Asha", link, minutes: 30 });
    expect(reset.html).toContain("30 minutes");
  });

  it("escape user-supplied names and addresses so they cannot inject markup", () => {
    const evil = `<script>alert(1)</script> "x" & 'y'`;
    for (const m of [
      inviteEmail({ to: "a@b.co", name: evil, link, hours: 1 }),
      resetEmail({ to: "a@b.co", name: evil, link, minutes: 1 }),
      passwordChangedEmail({ to: "a@b.co", name: evil, when: evil, how: "CHANGE" }),
      testEmail({ to: "a@b.co", sentBy: evil }),
    ]) {
      expect(m.html).not.toContain("<script>");
      expect(m.html).toContain("&lt;script&gt;");
    }
  });

  it("the password-changed notice tells the user what to do if it was not them", () => {
    const m = passwordChangedEmail({ to: "a@b.co", name: "Asha", when: "now", how: "CHANGE" });
    expect(m.text).toContain("not you");
    expect(m.html).toContain("Was this not you?");
  });

  it("never include a password in any template", () => {
    for (const m of all()) expect(m.text.toLowerCase()).not.toMatch(/temporary password:|your password is/);
  });
});
