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

// The owner's transfer of a hub to one of its managers (the prototype's emails.html `transfer`).
// When the hub holds private collections, it says what the free plan does to them (decision Q1):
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
      {paras.map((para) => (
        <Text key={para} style={text}>
          {para}
        </Text>
      ))}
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
        Accept ownership
      </Button>
      <Text style={{ ...small, marginTop: "16px" }}>{after}</Text>
    </EmailLayout>,
  );
  return {
    subject,
    html,
    text: `${title}\n\n${lead}\n\n${paras.map((para) => `${para}\n\n`).join("")}Accept ownership: ${url.href}\n\n${after}\n\nSent to ${input.recipient} ${reason}\n${note}\n${supportLine(input.supportUrl)}\n\nntumie.\n${productSite(input.supportUrl)}\n${companyLine()}`,
  };
}
