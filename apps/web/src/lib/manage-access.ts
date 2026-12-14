import "server-only";
import type { SessionView } from "@ntumie/types";
import { redirect } from "next/navigation";
import { currentRole, type ManagePage, managePages } from "./manage-sections";
import { readSession } from "./session";

/**
 * Who is asking for a page of Manage: signed out goes to sign in and back; a page outside the
 * person's role is refused (`allowed` false). The hub is the person's current hub, and the API checks
 * their role in it again on every read.
 */
export async function manageAccess(page: ManagePage, path: string) {
  const session = await readSession();
  if (!session) redirect(`/sign-in?returnTo=${encodeURIComponent(path)}`);
  const hub = session.hubs.find((row) => row.id === session.currentHubId) ?? null;
  return {
    session: session as SessionView,
    hub,
    role: currentRole(session),
    allowed: managePages(session).has(page),
  };
}
