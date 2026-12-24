import { type RenderedEmail, renderEmail } from "./layout.js";

// The owner's transfer of a hub to one of its managers (the prototype's emails.html `transfer`).
// When the hub holds private collections, it says what the free plan does to them:
// the email never knows the recipient's plan, so it says "if".
export async function renderHubTransfer(input: {
  ownerName: string;
  hubName: string;
  hasPrivate: boolean;
  acceptUrl: string;
  supportUrl: string;
  recipient: string;
}): Promise<RenderedEmail> {
  const url = new URL(input.acceptUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Invalid transfer URL");
  const who = input.ownerName.trim() || "The owner";
  const first = who.split(/\s+/)[0];
  const hub = input.hubName.trim() || "a hub";
  const subject = `${who} wants you to own ${hub}`;
  const title = `Own ${hub}`;
  const preview = `${first} stays on as a manager.`;
  const lead = `Accepting makes you the owner of ${hub}. ${first} stays on as a manager.`;
  const paras = input.hasPrivate
    ? [
        "Private collections are premium: if you're on the free plan, this hub's private collections become read-only until you upgrade or make them public or link-only.",
      ]
    : [];
  const after = `It waits until you accept or ${first} cancels it.`;
  const reason = `because ${who} asked to transfer a hub you manage on Ntumie to this address.`;
  const note = "If you don't want to, ignore it: you stay a manager and nothing changes.";
  const footer = { recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note };
  const { html, text } = await renderEmail({
    preview: preview,
    title: title,
    paras: [lead, ...paras],
    action: ["Accept ownership", url.href],
    after: after,
    footer,
  });
  return { subject: subject, html, text };
}
