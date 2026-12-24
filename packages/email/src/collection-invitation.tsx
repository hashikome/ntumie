import { type RenderedEmail, renderEmail } from "./layout.js";

// A collection shared with an address, as a reader or a contributor, with the person's own message
// (the prototype's emails.html `collection-invite`). One email for an address
// with or without an account: opening it signs in, or makes an account, with this address.
export async function renderCollectionInvitation(input: {
  inviterName: string;
  collectionTitle: string;
  role: "viewer" | "contributor";
  message?: string | null;
  collectionUrl: string;
  supportUrl: string;
  recipient: string;
}): Promise<RenderedEmail> {
  const url = new URL(input.collectionUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Invalid collection URL");
  const who = input.inviterName.trim() || "Someone";
  const first = who.split(/\s+/)[0];
  const title = input.collectionTitle.trim() || "A collection";
  const contributor = input.role === "contributor";
  const subject = contributor
    ? `${who} invited you to add to ${title}`
    : `${who} shared ${title} with you`;
  const lead = contributor
    ? `${who} invited you to add to a collection on Ntumie. You can read it and add links, notes and sections.`
    : `${who} shared a collection with you on Ntumie. You can read it.`;
  const message = input.message?.trim();
  const quoted = message ? `${first} wrote: “${message}”` : null;
  const after = "Sign in, or make an account, with this address. The invitation lasts 7 days.";
  const reason = contributor
    ? `because ${who} invited this address to contribute to a collection on Ntumie.`
    : `because ${who} shared a collection with this address on Ntumie.`;
  const note = "If you don't want it, ignore it: nothing changes unless you open it.";
  const footer = { recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note };
  const { html, text } = await renderEmail({
    preview: message ? `“${message}”` : lead,
    title: title,
    paras: quoted ? [lead, quoted] : [lead],
    action: ["Open the collection", url.href],
    after: after,
    footer,
  });
  return { subject: subject, html, text };
}
