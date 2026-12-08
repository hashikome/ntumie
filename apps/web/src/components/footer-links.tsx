"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { NativeForm } from "./native-form";
import { PopupClose } from "./popup-close";
import { Toast } from "./toast";

const links = [
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
  ["/help", "Help"],
] as const;

// The footer's links, the page you're on in ink, and Send feedback: a short form in a popup, never
// the mail app. Signed out, an address is optional, for a reply. Sent, the page says thanks.
export function FooterLinks({ signedIn }: { signedIn: boolean }) {
  const path = usePathname() ?? "/";
  const query = useSearchParams();
  const notice = query.get("notice");
  const back = path;
  return (
    <nav aria-label="Legal and help">
      {links.map(([href, label]) => (
        <a
          key={href}
          href={href}
          aria-current={path === href || path.startsWith(`${href}/`) ? "page" : undefined}
        >
          {label}
        </a>
      ))}
      <button className="pub-fb" type="button" popoverTarget="feedback">
        Send feedback
      </button>
      <div
        id="feedback"
        className="confirm-pop feedback-pop card"
        popover="auto"
        role="dialog"
        aria-labelledby="feedback-h"
      >
        <PopupClose popover="feedback" />
        <h3 id="feedback-h">What should we know?</h3>
        <p>
          An idea, something that confused you, or what you like. For a problem with your account,
          use <a href="/help/contact">Contact support</a>.
        </p>
        <NativeForm action="/forms/feedback" className="feedback-form">
          <input type="hidden" name="returnTo" value={back} />
          <label htmlFor="feedback-msg">Your feedback</label>
          <textarea id="feedback-msg" name="message" rows={5} maxLength={2000} required />
          {!signedIn && (
            <>
              <label htmlFor="feedback-email">
                Your email <small>(optional, if you'd like a reply)</small>
              </label>
              <input
                id="feedback-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
              />
            </>
          )}
          <div className="confirm-acts">
            <button
              className="btn quiet"
              type="button"
              popoverTarget="feedback"
              popoverTargetAction="hide"
            >
              Cancel
            </button>
            <button className="btn primary" type="submit">
              Send
            </button>
          </div>
        </NativeForm>
      </div>
      {notice === "feedback-sent" && (
        <Toast message="Thanks. Your feedback was sent to the Ntumie team." />
      )}
      {notice === "feedback-failed" && (
        <Toast tone="info" message="Your feedback couldn't be sent. Try again in a minute." />
      )}
    </nav>
  );
}
