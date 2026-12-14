import { Button, render, Text } from "@react-email/components";
import {
  companyLine,
  EmailLayout,
  productSite,
  type RenderedEmail,
  supportLine,
} from "./code-email.js";

const text = { fontSize: "16px", lineHeight: "24px", margin: "16px 0 0" };
const small = { fontSize: "14px", lineHeight: "21px", margin: "12px 0 0" };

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
  const after = "It lasts 30 days.";
  const reason = `because ${who} invited this address to ${verb} a hub on Ntumie.`;
  const note = "If you don't want to, ignore it: nothing changes unless you accept.";
  const html = await render(
    <EmailLayout
      lang="en"
      preview={preview}
      footer={{ recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note }}
    >
      <Text style={{ fontSize: "20px", lineHeight: "28px", fontWeight: 700, margin: "28px 0 0" }}>
        {title}
      </Text>
      <Text style={text}>{lead}</Text>
      <Text style={text}>{para}</Text>
      <Button
        href={url.href}
        style={{
          backgroundColor: "#1e3fbf",
          color: "#ffffff",
          borderRadius: "8px",
          padding: "12px 22px",
          marginTop: "24px",
          fontSize: "16px",
          fontWeight: 700,
          textDecoration: "none",
        }}
      >
        Accept invitation
      </Button>
      <Text style={{ ...small, marginTop: "16px" }}>{after}</Text>
    </EmailLayout>,
  );
  return {
    subject,
    html,
    text: `${title}\n\n${lead}\n\n${para}\n\nAccept invitation: ${url.href}\n\n${after}\n\nSent to ${input.recipient} ${reason}\n${note}\n${supportLine(input.supportUrl)}\n\nntumie.\n${productSite(input.supportUrl)}\n${companyLine()}`,
  };
}
