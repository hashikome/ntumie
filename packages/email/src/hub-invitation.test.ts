import { describe, expect, it } from "bun:test";
import { renderHubInvitation } from "./hub-invitation.js";

const base = {
  inviterName: "Amina Hassan",
  hubName: "Kitchen garden notes",
  acceptUrl: "https://ntumie.link/invitations/accept#token=abc",
  supportUrl: "https://ntumie.link/help/contact",
  recipient: "wanjiru@example.org",
};

describe("hub invitation email", () => {
  it("invites a manager in the approved words", async () => {
    const mail = await renderHubInvitation({ ...base, role: "manager" });
    expect(mail.subject).toBe("You're invited to manage Kitchen garden notes");
    for (const part of [
      "Manage Kitchen garden notes",
      "Amina Hassan invited you to manage Kitchen garden notes.",
      "Managers run it with the owner: its people, its profile and every collection.",
      "Accept invitation: https://ntumie.link/invitations/accept#token=abc",
      "It lasts 30 days.",
      "because Amina Hassan invited this address to manage a hub on Ntumie.",
      "If you don't want to, ignore it: nothing changes unless you accept.",
    ])
      expect(mail.text).toContain(part);
    expect(mail.html).toContain("Accept invitation");
  });

  it("invites an editor to the hub's collections, not its people", async () => {
    const mail = await renderHubInvitation({ ...base, role: "editor" });
    expect(mail.subject).toBe("You're invited to edit Kitchen garden notes");
    expect(mail.text).toContain("Amina Hassan invited you to edit Kitchen garden notes.");
    expect(mail.text).toContain(
      "Editors make and edit every collection in the hub. They don't manage its people or settings.",
    );
  });

  it("refuses a link that isn't http(s)", async () => {
    await expect(
      renderHubInvitation({ ...base, role: "editor", acceptUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
  });
});
