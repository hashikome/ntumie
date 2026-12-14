import type { ReactNode } from "react";
import { ManageNav } from "../../components/manage-nav";
import { ManageUnavailable } from "../../components/manage-refusals";
import { manageItems } from "../../lib/manage-sections";
import { readSession } from "../../lib/session";

// Manage's frame (prototype manage.js): the side list of the pages this person's role opens, then
// the page. Signed out, each page sends the person to sign in.
export default async function ManageLayout({ children }: { children: ReactNode }) {
  const session = await readSession();
  if (!session) return children;
  const items = manageItems(session);
  if (!items.length) return <ManageUnavailable />;
  return (
    <div className="home3 manage">
      <ManageNav items={items} />
      <div className="home-main manage-content">{children}</div>
    </div>
  );
}
