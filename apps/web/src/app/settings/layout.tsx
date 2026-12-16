import type { ReactNode } from "react";
import { SettingsNav } from "../../components/settings-nav";

export const dynamic = "force-dynamic";

// Settings' frame (prototype settings.js): the side list of its pages, then the page. Each page
// reads what it shows and sends a signed-out visitor to sign in.
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="home3 settings">
      <SettingsNav />
      <div className="home-main">{children}</div>
    </div>
  );
}
