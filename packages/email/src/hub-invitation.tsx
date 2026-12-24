import { type RenderedEmail, renderEmail } from "./layout.js";

// An invitation to run a hub as a manager, or to edit its collections as an editor (the prototype's
// emails.html `manager-invite` and `editor-invite`). The inviter is named without a pronoun: the
// prototype's "with her" assumes one we don't know.
export async function renderHubInvitation(input: {
  inviterName: string;
  hubName: string;
  role: "manager" | "editor";
  acceptUrl: string;
  supportUrl: string;
  recipient: string;
}): Promise<RenderedEmail> {
  const url = new URL(input.acceptUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Invalid invitation URL");
  const who = input.inviterName.trim() || "Someone";
  const hub = input.hubName.trim() || "a hub";
  const manager = input.role === "manager";
  const verb = manager ? "manage" : "edit";
  const subject = `You're invited to ${verb} ${hub}`;
  const title = `${manager ? "Manage" : "Edit"} ${hub}`;
  const preview = manager
    ? `${who} invited you to manage it.`
    : `${who} invited you to edit its collections.`;
  const lead = `${who} invited you to ${verb} ${hub}.`;
  const para = manager
    ? "Managers run it with the owner: its people, its profile and every collection."
    : "Editors make and edit every collection in the hub. They don't manage its people or settings.";
  const after = "It lasts 7 days.";
  const reason = `because ${who} invited this address to ${verb} a hub on Ntumie.`;
  const note = "If you don't want to, ignore it: nothing changes unless you accept.";
  const footer = { recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note };
  const { html, text } = await renderEmail({
    preview: preview,
    title: title,
    paras: [lead, para],
    action: ["Accept invitation", url.href],
    after: after,
    footer,
  });
  return { subject: subject, html, text };
}
