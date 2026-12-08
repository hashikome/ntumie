import { render, Text } from "@react-email/components";
import { EmailLayout, type RenderedEmail } from "./code-email.js";

const text = { fontSize: "16px", lineHeight: "24px", margin: "16px 0 0" };
const small = { fontSize: "14px", lineHeight: "21px", margin: "12px 0 0", color: "#4b5578" };

// A message from Help's Contact support or the footer's Send feedback, to the support inbox. Its
// Reply-To is the person, so a reply answers them; it says who wrote and whether they were signed in,
// then their words as they wrote them.
export async function renderSupportMessage(input: {
  kind: "support" | "feedback";
  /** The address to reply to; feedback may come without one. */
  from?: string;
  /** The account's username when they wrote signed in. */
  username?: string;
  message: string;
  supportInbox: string;
  supportUrl: string;
}): Promise<RenderedEmail> {
  const sender = input.from ?? "someone who left no address";
  const who = input.username
    ? `${sender} (signed in as ${input.username})`
    : `${sender} (not signed in)`;
  const feedback = input.kind === "feedback";
  const subject = `${feedback ? "Feedback" : "Support"}: a message from ${sender}`;
  const heading = feedback ? "Feedback from the footer" : "A message from Contact support";
  const answer = input.from
    ? "Reply to this email to answer them."
    : "They left no address to answer.";
  const html = await render(
    <EmailLayout
      lang="en"
      preview={input.message.slice(0, 90)}
      footer={{
        recipient: input.supportInbox,
        reason: feedback
          ? "because someone sent Ntumie feedback."
          : "because someone wrote to Ntumie's support from Help.",
        supportUrl: input.supportUrl,
        prompt: answer,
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
    text: `${heading}\n\nFrom ${who}\n\n${input.message}\n\n${answer}`,
  };
}
