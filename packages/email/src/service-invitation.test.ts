import { describe, expect, it } from "bun:test";
import { renderServiceInvitation } from "./service-invitation.js";

const base = {
  invitationUrl: "https://ntumie.link/invitations/accept#token=abc",
  supportUrl: "https://ntumie.link/help/contact",
  recipient: "grace@example.org",
};

describe("team invitation emails", () => {
  it("invites a moderator in the approved words", async () => {
    const mail = await renderServiceInvitation({
      ...base,
      role: "moderator",
      inviterName: "ntumie.",
    });
    expect(mail.subject).toBe("Join the Ntumie team as a moderator");
    for (const part of [
      "Join the Ntumie team",
      "ntumie., Ntumie's admin, invited you to join the Ntumie team as a moderator.",
      "No one on the team can open private collections.",
      "Accept invitation: https://ntumie.link/invitations/accept#token=abc",
      "It lasts 7 days.",
      "Sent to grace@example.org because Ntumie's admin invited this address to Ntumie's team.",
      "If you weren't expecting it, ignore it: nothing changes unless you accept.",
    ])
      expect(mail.text).toContain(part);
    // A one-time link stays behind its button; the plain text writes it after its words.
    expect(mail.html).toContain('href="https://ntumie.link/invitations/accept#token=abc"');
    expect(mail.html).not.toContain(">https://ntumie.link/invitations/accept#token=abc</a>");
  });

  it("names a manager who sent a moderator's invitation", async () => {
    const mail = await renderServiceInvitation({
      ...base,
      role: "moderator",
      inviterName: "Zawadi Said",
      inviterIsManager: true,
    });
    expect(mail.text).toContain(
      "Zawadi Said, a manager on the Ntumie team, invited you to join the Ntumie team as a moderator.",
    );
    expect(mail.text).toContain("because a manager on Ntumie's team invited this address");
  });

  it("invites a manager in the approved words", async () => {
    const mail = await renderServiceInvitation({
      ...base,
      role: "manager",
      inviterName: "ntumie.",
    });
    expect(mail.subject).toBe("Join the Ntumie team as a manager");
    for (const part of [
      "ntumie., Ntumie's admin, invited you to join the Ntumie team as a manager.",
      "Managers look after accounts and hubs, and invite and remove moderators, as well as working reports and holds.",
      "No one on the team can open private collections.",
      "It lasts 7 days.",
    ])
      expect(mail.text).toContain(part);
  });

  it("asks the ntumie. account to set up its sign-in", async () => {
    const mail = await renderServiceInvitation({
      ...base,
      role: "admin",
      recipient: "admin@ntumie.link",
    });
    expect(mail.subject).toBe("Set up your sign-in: you're Ntumie's admin");
    for (const part of [
      "You're Ntumie's admin",
      "The ntumie. account is ready: it runs the service and owns @ntumie, the official guides.",
      "Set up your sign-in: https://ntumie.link/invitations/accept#token=abc",
      "It lasts 7 days.",
      "because this address is Ntumie's admin account.",
    ])
      expect(mail.text).toContain(part);
  });

  it("refuses a link that isn't http(s)", async () => {
    await expect(
      renderServiceInvitation({ ...base, role: "moderator", invitationUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
  });
});
