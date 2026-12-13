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

// A collection shared with an address, as a reader or a contributor, with the person's own message
// (the prototype's emails.html `collection-invite`, approved 13 December 2026). One email for an address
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
  const after = "Sign in, or make an account, with this address. The invitation lasts 30 days.";
  const reason = contributor
    ? `because ${who} invited this address to contribute to a collection on Ntumie.`
    : `because ${who} shared a collection with this address on Ntumie.`;
  const note = "If you don't want it, ignore it: nothing changes unless you open it.";
  const html = await render(
    <EmailLayout
      lang="en"
      preview={message ? `“${message}”` : lead}
      footer={{ recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note }}
    >
      <Text style={{ fontSize: "20px", lineHeight: "28px", fontWeight: 700, margin: "28px 0 0" }}>
        {title}
      </Text>
      <Text style={text}>{lead}</Text>
      {quoted && <Text style={text}>{quoted}</Text>}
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
        Open the collection
      </Button>
      <Text style={{ ...small, marginTop: "16px" }}>{after}</Text>
    </EmailLayout>,
  );
  return {
    subject,
    html,
    text: `${title}\n\n${lead}\n\n${quoted ? `${quoted}\n\n` : ""}Open the collection: ${url.href}\n\n${after}\n\nSent to ${input.recipient} ${reason}\n${note}\n${supportLine(input.supportUrl)}\n\nntumie.\n${productSite(input.supportUrl)}\n${companyLine()}`,
  };
}
