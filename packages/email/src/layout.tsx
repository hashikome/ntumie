import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  render,
  Section,
  Text,
} from "@react-email/components";
import type { CSSProperties, ReactNode } from "react";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

// No background or text colour anywhere: the reader's mail app supplies them, so the email follows
// its light or dark theme. Only the wordmark's dot and the one button take the brand's blue, which
// reads on both (prototype emails.html). Secondary text is marked by size, because a fixed grey fails
// on one theme or the other.
const blue = "#1E3FBF";
const font = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const styles = {
  body: { fontFamily: font, fontSize: "16px", lineHeight: "24px", margin: 0 },
  container: { maxWidth: "560px", margin: "0 auto", padding: "32px 24px" },
  title: {
    margin: "32px 0 0",
    fontSize: "24px",
    lineHeight: "32px",
    fontWeight: 600,
    letterSpacing: "-0.01em",
  },
  text: { fontSize: "16px", lineHeight: "24px", margin: "16px 0 0" },
  after: { fontSize: "14px", lineHeight: "21px", margin: "12px 0 0" },
  action: {
    display: "inline-block",
    padding: "12px 22px",
    borderRadius: "8px",
    backgroundColor: blue,
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: 600,
    textDecoration: "none",
  },
  small: { margin: 0, fontSize: "12px", lineHeight: "18px" },
} as const;
// A phone gives the button the full width; a dark theme lightens the dot (the dark primary).
const headStyle =
  "@media (max-width:600px){.action{display:block!important;text-align:center!important}}" +
  "@media (prefers-color-scheme:dark){.dot{color:#8FA3FF!important}}[data-ogsc] .dot{color:#8FA3FF!important}";

/** The wordmark, "ntumie" with its blue dot. */
function Wordmark({ size }: { size: number }) {
  return (
    <Text
      style={{
        margin: 0,
        fontSize: `${size}px`,
        lineHeight: 1,
        fontWeight: 800,
        letterSpacing: "-0.03em",
      }}
    >
      ntumie
      <span className="dot" style={{ color: blue }}>
        .
      </span>
    </Text>
  );
}

/** The email's headline. */
export function EmailTitle({ children }: { children: ReactNode }) {
  return (
    <Heading as="h1" style={styles.title}>
      {children}
    </Heading>
  );
}
/** A paragraph of the body: the lead, then what follows it. */
function EmailText({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <Text style={{ ...styles.text, ...style }}>{children}</Text>;
}
/** The one action, a button. */
function EmailAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "28px 0 0" }}>
      <Link className="action" href={href} style={styles.action}>
        {children}
      </Link>
    </Section>
  );
}
/** The line under the action ("It lasts 7 days."). */
function EmailAfter({ children }: { children: ReactNode }) {
  return <Text style={styles.after}>{children}</Text>;
}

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
        <style>{headStyle}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Wordmark size={22} />
          {children}
          <EmailFooter {...footer} />
        </Container>
      </Body>
    </Html>
  );
}

// The sign-off under the wordmark: the company, never the product (workspace templates/email.md).
function companyLine(): string {
  return `© ${new Date().getUTCFullYear()} Shikome Technology Limited, Dar es Salaam, Tanzania.`;
}

export interface EmailFooterProps {
  recipient: string;
  /** Why this reached them, finishing "Sent to <recipient> ...". */
  reason: string;
  supportUrl: string;
  /** What to do if they didn't expect it. */
  prompt?: string;
  /** Leave out "Need help?" (an email to the support inbox itself). */
  noHelp?: boolean;
}

// The product's own address, under its wordmark: the support page is on the web app, so its origin
// is the product's site, and Help is under it.
function productSite(supportUrl: string): string {
  return new URL(supportUrl).origin;
}
/**
 * The plain-text twin, in the HTML's words and order (prototype emails.html text()): the name, the
 * headline, the body, the action's address, then who and why, help and the sign-off.
 */
function plainText(email: {
  title: string;
  paras: string[];
  action?: [string, string];
  after?: string;
  footer: EmailFooterProps;
}): string {
  const site = productSite(email.footer.supportUrl);
  const prompt = email.footer.prompt ?? defaultPrompt;
  return [
    "Ntumie",
    "",
    email.title,
    "",
    ...email.paras.flatMap((para) => [para, ""]),
    ...(email.action ? [`${email.action[0]}: ${email.action[1]}`, ""] : []),
    ...(email.after ? [email.after, ""] : []),
    "--",
    `Sent to ${email.footer.recipient} ${email.footer.reason}`,
    prompt,
    ...(email.footer.noHelp
      ? []
      : ["", `Need help? See Help (${site}/help), or reply to this email to contact support.`]),
    "",
    "Ntumie",
    site,
    companyLine(),
  ].join("\n");
}

const defaultPrompt = "Didn't request this? You can safely ignore this email.";

// Why this came, what to do about it, help, then the name. Links stay plain so the mail app colours
// them for its theme.
function EmailFooter({
  recipient,
  reason,
  supportUrl,
  prompt = defaultPrompt,
  noHelp,
}: EmailFooterProps) {
  const site = productSite(supportUrl);
  return (
    <>
      <Hr style={{ margin: "40px 0 20px", border: 0, borderTop: "1px solid #8884" }} />
      <Text style={styles.small}>{`Sent to ${recipient} ${reason}`}</Text>
      <Text style={{ ...styles.small, marginTop: "4px" }}>{prompt}</Text>
      {!noHelp && (
        <Text style={{ ...styles.small, marginTop: "12px" }}>
          {/* The prototype's help line (emails.html). Help is the product's guide, so the plain
              text writes its address out; a reply reaches support because every email's Reply-To
              is the support inbox. */}
          Need help? See <a href={`${site}/help`}>Help</a>, or reply to this email to contact
          support.
        </Text>
      )}
      <Section style={{ margin: "24px 0 0" }}>
        <Wordmark size={15} />
      </Section>
      <Text style={{ ...styles.small, marginTop: "4px" }}>
        <a href={site}>{new URL(site).host}</a>
      </Text>
      <Text style={{ ...styles.small, marginTop: "2px", opacity: 0.75 }}>{companyLine()}</Text>
    </>
  );
}

/**
 * An email of the standard shape (prototype emails.html): the headline, its paragraphs, the one
 * action, the line after it and the footer, as HTML and as its plain-text twin in the same words.
 */
export async function renderEmail(email: {
  preview: string;
  title: string;
  paras: string[];
  action: [string, string];
  after: string;
  footer: EmailFooterProps;
}): Promise<{ html: string; text: string }> {
  const html = await render(
    <EmailLayout lang="en" preview={email.preview} footer={email.footer}>
      <EmailTitle>{email.title}</EmailTitle>
      {email.paras.map((para) => (
        <EmailText key={para}>{para}</EmailText>
      ))}
      <EmailAction href={email.action[1]}>{email.action[0]}</EmailAction>
      <EmailAfter>{email.after}</EmailAfter>
    </EmailLayout>,
  );
  return { html, text: plainText(email) };
}
