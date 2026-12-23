import { Button, render, Text } from "@react-email/components";
import {
  companyLine,
  EmailLayout,
  productSite,
  type RenderedEmail,
  supportLine,
} from "./layout.js";

const text = { fontSize: "16px", lineHeight: "24px", margin: "16px 0 0" };
const small = { fontSize: "14px", lineHeight: "21px", margin: "16px 0 0" };

// A prepared file is ready: a hub export too big to download at once, or Download your data. One
// plain email each: what was prepared, Download (it opens signed in), how long it works and for whom.
export async function renderFileReady(input: {
  kind: "export" | "data";
  /** For an export, what it holds and its format: "All collections (5), as an Excel workbook". */
  what?: string;
  downloadUrl: string;
  /** The last day it works, in the person's time zone: "30 December 2026". */
  until: string;
  recipient: string;
  supportUrl: string;
}): Promise<RenderedEmail> {
  const url = new URL(input.downloadUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Invalid download URL");
  const title = input.kind === "export" ? "Your export is ready" : "Your data is ready to download";
  const lead =
    input.kind === "export"
      ? input.what?.trim()
        ? `Your export is ready to download: ${input.what.trim()}.`
        : "Your export is ready to download."
      : "A copy of everything that's yours on Ntumie is ready: your collections, comments, saves, subscriptions and account.";
  const after = `It works until ${input.until}, only for you: you sign in to download it.`;
  const reason =
    input.kind === "export"
      ? "because you asked for an export on Ntumie."
      : "because you asked for a copy of your data on Ntumie.";
  const note = "Didn't ask for it? You can ignore this email; the file is deleted after 7 days.";
  const html = await render(
    <EmailLayout
      lang="en"
      preview={`Works until ${input.until}, only for you.`}
      footer={{ recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note }}
    >
      <Text style={{ fontSize: "20px", lineHeight: "28px", fontWeight: 700, margin: "28px 0 0" }}>
        {title}
      </Text>
      <Text style={text}>{lead}</Text>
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
        Download
      </Button>
      <Text style={small}>{after}</Text>
    </EmailLayout>,
  );
  return {
    subject: title,
    html,
    text: `${title}\n\n${lead}\n\nDownload: ${url.href}\n\n${after}\n\nSent to ${input.recipient} ${reason}\n${note}\n${supportLine(input.supportUrl)}\n\nntumie.\n${productSite(input.supportUrl)}\n${companyLine()}`,
  };
}
