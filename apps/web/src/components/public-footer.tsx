import { readSession } from "../lib/session";
import { FooterLinks } from "./footer-links";

// The public pages' footer (prototype pub-foot): one lean line across the window, its edges the
// bar's: the company, then Privacy, Terms, Help and Send feedback. It follows the page's <main>
// (the @foot slot): Landing and About always, Privacy, Terms and Help only signed out, when the
// account menu doesn't hold these.
export async function PublicFooter({ always = false }: { always?: boolean }) {
  const session = await readSession();
  if (session && !always) return null;
  return (
    <footer className="pub-foot">
      <div className="pub-foot-in">
        <FooterLinks signedIn={Boolean(session)} />
        <p>© {new Date().getFullYear()} Shikome Technology Limited</p>
      </div>
    </footer>
  );
}
