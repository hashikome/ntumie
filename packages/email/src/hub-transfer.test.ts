import { describe, expect, it } from "bun:test";
import { renderHubTransfer } from "./hub-transfer.js";

const base = {
  ownerName: "Amina Hassan",
  hubName: "Kitchen garden notes",
  acceptUrl: "https://ntumie.link/invitations/accept#token=abc",
  supportUrl: "https://ntumie.link/help/contact",
  recipient: "juma@example.org",
};

describe("hub transfer email", () => {
  it("asks the manager to own the hub in the approved words", async () => {
    const mail = await renderHubTransfer({ ...base, hasPrivate: false });
    expect(mail.subject).toBe("Amina Hassan wants you to own Kitchen garden notes");
    for (const part of [
      "Own Kitchen garden notes",
      "Accepting makes you the owner of Kitchen garden notes. Amina stays on as a manager.",
      "Accept ownership: https://ntumie.link/invitations/accept#token=abc",
      "It waits until you accept or Amina cancels it.",
      "because Amina Hassan asked to transfer a hub you manage on Ntumie to this address.",
      "If you don't want to, ignore it: you stay a manager and nothing changes.",
    ])
      expect(mail.text).toContain(part);
    expect(mail.text).not.toContain("premium");
    expect(mail.html).toContain("Accept ownership");
  });

  it("warns about the free plan only when the hub has private collections", async () => {
    const mail = await renderHubTransfer({ ...base, hasPrivate: true });
    expect(mail.text).toContain(
      "Private collections are premium: if you're on the free plan, this hub's private collections become read-only until you upgrade or make them public or link-only.",
    );
  });

  it("refuses a link that isn't http(s)", async () => {
    await expect(
      renderHubTransfer({ ...base, hasPrivate: false, acceptUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
  });
});
