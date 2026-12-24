import { type RenderedEmail, renderEmail } from "./layout.js";

// The team's invitations, in the prototype's words (emails.html): a moderator's (`team-invite`) and a
// manager's (`team-invite-manager`), and the admin's own (`admin-invite`), sent once to the ntumie.
// account's address when the account is made, to set up how it signs in.
export async function renderServiceInvitation(input: {
  role: "admin" | "manager" | "moderator";
  /** Who sent a manager's or moderator's invitation, as Ntumie shows them. */
  inviterName?: string | null;
  /** A manager sent it (a moderator's invitation); otherwise the admin did. */
  inviterIsManager?: boolean;
  invitationUrl: string;
  supportUrl: string;
  recipient: string;
}): Promise<RenderedEmail> {
  const url = new URL(input.invitationUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Invalid invitation URL");
  const admin = input.role === "admin";
  const who = input.inviterName?.trim() || "ntumie.";
  const sender = input.inviterIsManager
    ? { as: "a manager on the Ntumie team", reason: "a manager on Ntumie's team" }
    : { as: "Ntumie's admin", reason: "Ntumie's admin" };
  const words = admin
    ? {
        subject: "Set up your sign-in: you're Ntumie's admin",
        preview: "The ntumie. account is ready. Set up how you sign in.",
        title: "You're Ntumie's admin",
        lead: "The ntumie. account is ready: it runs the service and owns @ntumie, the official guides.",
        para: "Set up how you sign in: confirm it's you, add a passkey, then a password and an authenticator app as a fallback. Until then, nobody can sign in to it.",
        action: "Set up your sign-in",
        reason: "because this address is Ntumie's admin account.",
        note: "If you weren't expecting it, don't open the link, and tell whoever runs Ntumie's servers.",
      }
    : input.role === "manager"
      ? {
          subject: "Join the Ntumie team as a manager",
          preview: `${who} invited you to look after accounts, hubs and moderators.`,
          title: "Join the Ntumie team",
          lead: `${who}, Ntumie's admin, invited you to join the Ntumie team as a manager.`,
          para: "Managers look after accounts and hubs, and invite and remove moderators, as well as working reports and holds. No one on the team can open private collections.",
          action: "Accept invitation",
          reason: "because Ntumie's admin invited this address to Ntumie's team.",
          note: "If you weren't expecting it, ignore it: nothing changes unless you accept.",
        }
      : {
          subject: "Join the Ntumie team as a moderator",
          preview: `${who} invited you to work reports and holds.`,
          title: "Join the Ntumie team",
          lead: `${who}, ${sender.as}, invited you to join the Ntumie team as a moderator.`,
          para: "Moderators work the reports readers send, and hold public collections that break the rules. No one on the team can open private collections.",
          action: "Accept invitation",
          reason: `because ${sender.reason} invited this address to Ntumie's team.`,
          note: "If you weren't expecting it, ignore it: nothing changes unless you accept.",
        };
  const after = "It lasts 7 days.";
  const footer = {
    recipient: input.recipient,
    reason: words.reason,
    supportUrl: input.supportUrl,
    prompt: words.note,
  };
  const { html, text } = await renderEmail({
    preview: words.preview,
    title: words.title,
    paras: [words.lead, words.para],
    action: [words.action, url.href],
    after: after,
    footer,
  });
  return { subject: words.subject, html, text };
}
