import { describe, expect, it } from "bun:test";
import { renderCollectionInvitation } from "./collection-invitation.js";

const base = {
  inviterName: "Amina Hassan",
  collectionTitle: "Starting a kitchen garden",
  collectionUrl: "https://ntumie.link/c/invite#token=abc",
  supportUrl: "https://ntumie.link/help/contact",
  recipient: "baraka@example.org",
};

describe("collection invitation email", () => {
  it("shares to read, with the person's message, in the approved words", async () => {
    const mail = await renderCollectionInvitation({
      ...base,
      role: "viewer",
      message: "The compost part is the one I wish I'd read first.",
    });
    expect(mail.subject).toBe("Amina Hassan shared Starting a kitchen garden with you");
    for (const part of [
      "Amina Hassan shared a collection with you on Ntumie. You can read it.",
      "Amina wrote: “The compost part is the one I wish I'd read first.”",
      "Open the collection: https://ntumie.link/c/invite#token=abc",
      "Sign in, or make an account, with this address. The invitation lasts 30 days.",
      "If you don't want it, ignore it: nothing changes unless you open it.",
    ])
      expect(mail.text).toContain(part);
    expect(mail.html).toContain("Open the collection");
  });

  it("invites a contributor, and leaves out an empty message", async () => {
    const mail = await renderCollectionInvitation({ ...base, role: "contributor", message: "  " });
    expect(mail.subject).toBe("Amina Hassan invited you to add to Starting a kitchen garden");
    expect(mail.text).toContain("You can read it and add links, notes and sections.");
    expect(mail.text).not.toContain("wrote:");
  });

  it("escapes a message as text, never markup", async () => {
    const mail = await renderCollectionInvitation({
      ...base,
      role: "viewer",
      message: "<b>hi</b>",
    });
    expect(mail.html).not.toContain("<b>hi</b>");
  });

  it("refuses an address that isn't http(s)", async () => {
    await expect(
      renderCollectionInvitation({ ...base, role: "viewer", collectionUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
  });
});
