import { webServerConfig } from "@ntumie/config/web-server";

// The public pages' footer (prototype pub-foot): one lean line, the company, then Privacy, Terms, Help
// and Send feedback (owner, 7 December 2026). Signed in, the account menu holds these instead.
export function PublicFooter() {
  const email = webServerConfig().supportEmail;
  return (
    // Inside <main>, a footer is not the page's footer by itself; it says so.
    <footer className="pub-foot" role="contentinfo">
      <div className="pub-foot-in">
        <nav aria-label="Legal and help">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/help">Help</a>
          {email && (
            <a href={`mailto:${email}?${new URLSearchParams({ subject: "Feedback on Ntumie" })}`}>
              Send feedback
            </a>
          )}
        </nav>
        <p>© {new Date().getFullYear()} Shikome Technology Limited</p>
      </div>
    </footer>
  );
}
