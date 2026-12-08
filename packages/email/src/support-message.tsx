import { render, Text } from "@react-email/components";
import { EmailLayout, type RenderedEmail } from "./code-email.js";

const text = { fontSize: "16px", lineHeight: "24px", margin: "16px 0 0" };
const small = { fontSize: "14px", lineHeight: "21px", margin: "12px 0 0", color: "#4b5578" };

// A message from Help's Contact support, to the support inbox. Its Reply-To is the person, so a reply
// answers them; it says who wrote and whether they were signed in, then their words as they wrote them.
export async function renderSupportMessage(input: {
  /** The address to reply to. */
  from: string;
  /** The account's username when they wrote signed in. */
  username?: string;
  message: string;
  supportInbox: string;
  supportUrl: string;
}): Promise<RenderedEmail> {
  const who = input.username
    ? `${input.from} (signed in as ${input.username})`
    : `${input.from} (not signed in)`;
  const subject = `Support: a message from ${input.from}`;
  const heading = "A message from Contact support";
  const html = await render(
    <EmailLayout
      lang="en"
      preview={input.message.slice(0, 90)}
      footer={{
        recipient: input.supportInbox,
        reason: "because someone wrote to Ntumie's support from Help.",
        supportUrl: input.supportUrl,
        prompt: "Reply to this email to answer them.",
      }}
    >
      <Text style={{ fontSize: "20px", lineHeight: "28px", fontWeight: 700, margin: "28px 0 0" }}>
        {heading}
      </Text>
      <Text style={small}>From {who}</Text>
      <Text style={{ ...text, whiteSpace: "pre-wrap" }}>{input.message}</Text>
    </EmailLayout>,
  );
  return {
    subject,
    html,
    text: `${heading}\n\nFrom ${who}\n\n${input.message}\n\nReply to this email to answer them.`,
  };
}
