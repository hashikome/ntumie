import { type RenderedEmail, renderEmail } from "./layout.js";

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
  const footer = { recipient: input.recipient, reason, supportUrl: input.supportUrl, prompt: note };
  const { html, text } = await renderEmail({
    preview: `Works until ${input.until}, only for you.`,
    title: title,
    paras: [lead],
    action: ["Download", url.href],
    after: after,
    footer,
  });
  return { subject: title, html, text };
}
