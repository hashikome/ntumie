import { webServerConfig } from "@ntumie/config/web-server";

// The public pages' footer (prototype pub-foot): one lean line, the company, then Privacy, Terms, Help
// and Send feedback. Landing and About always end with it; Privacy, Terms and Help only signed out,
// when the account menu doesn't hold these.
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
            <a href={`mailto:${email}?subject=${encodeURIComponent("Feedback on Ntumie")}`}>
              Send feedback
            </a>
          )}
        </nav>
        <p>© {new Date().getFullYear()} Shikome Technology Limited</p>
      </div>
    </footer>
  );
}
