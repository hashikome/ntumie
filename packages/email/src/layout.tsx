import { Body, Container, Head, Hr, Html, Preview, Text } from "@react-email/components";
import type { ReactNode } from "react";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

// No background or text colour anywhere: the reader's mail app supplies them,
// so the email follows its light or dark theme. Secondary text is marked by
// size, because a fixed grey fails on one theme or the other.
const styles = {
  body: {
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    fontSize: "16px",
    lineHeight: "24px",
    margin: 0,
  },
  container: { maxWidth: "560px", margin: "0 auto", padding: "32px 24px" },
  wordmark: {
    fontSize: "22px",
    lineHeight: "28px",
    fontWeight: 700,
    letterSpacing: "-0.02em",
    margin: 0,
  },
} as const;

const footerStyles = {
  hr: { border: 0, borderTop: "1px solid #8884", margin: "40px 0 20px" },
  small: { fontSize: "13px", lineHeight: "20px", margin: "0 0 8px" },
  wordmark: {
    fontSize: "15px",
    lineHeight: "20px",
    fontWeight: 700,
    letterSpacing: "-0.02em",
    margin: "16px 0 0",
  },
  closing: { fontSize: "13px", lineHeight: "20px", margin: "4px 0 0" },
} as const;

// One layout for every email: the wordmark, the message, then the footer.
export function EmailLayout({
  lang,
  preview,
  children,
  footer,
}: {
  lang: string;
  preview: string;
  children: ReactNode;
  footer: EmailFooterProps;
}) {
  return (
    <Html lang={lang}>
      <Head>
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.wordmark}>ntumie.</Text>
          {children}
          <EmailFooter {...footer} />
        </Container>
      </Body>
    </Html>
  );
}

// The sign-off under the wordmark: the company, never the product (workspace templates/email.md).
export function companyLine(): string {
  return `© ${new Date().getUTCFullYear()} Shikome Technology Limited, Dar es Salaam, Tanzania.`;
}

export interface EmailFooterProps {
  recipient: string;
  /** Why this reached them, finishing "Sent to <recipient> ...". */
  reason: string;
  supportUrl: string;
  /** What to do if they didn't expect it. */
  prompt?: string;
}

// Support is a link on its words, opened on the device the reader is on; the plain
// text writes the address after them (workspace templates/email.md).
// The product's own address, under its wordmark: the support page is on the web
// app, so its origin is the product's site.
export function productSite(supportUrl: string): string {
  return new URL(supportUrl).origin;
}

export function supportLine(supportUrl: string): string {
  return `Need help? Visit support ${supportUrl}.`;
}

// Why this came, what to do about it, then the name. Links stay plain so the
// mail app colours them for its theme.
function EmailFooter({
  recipient,
  reason,
  supportUrl,
  prompt = "Didn't request this? You can safely ignore this email.",
}: EmailFooterProps) {
  return (
    <>
      <Hr style={footerStyles.hr} />
      <Text style={footerStyles.small}>{`Sent to ${recipient} ${reason}`}</Text>
      <Text style={footerStyles.small}>{prompt}</Text>
      <Text style={footerStyles.small}>
        Need help? <a href={supportUrl}>Visit support</a>.
      </Text>
      <Text style={footerStyles.wordmark}>ntumie.</Text>
      <Text style={footerStyles.closing}>
        <a href={productSite(supportUrl)}>{productSite(supportUrl)}</a>
      </Text>
      <Text style={footerStyles.closing}>{companyLine()}</Text>
    </>
  );
}
