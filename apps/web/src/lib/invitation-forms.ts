import "server-only";
import type { InvitationPreview } from "@ntumie/types";
import { serverCookie } from "./cookies";
import { formPost, readSealed, redirectResponse, sealFlow } from "./form-server";
import type { ApiPath } from "./http";
import { invitationCard } from "./invitation-path";
import { inviteOutcome } from "./invite-outcome";
import { accountFingerprint, pendingActionCookie } from "./pending-action";
import { readSession } from "./session";
import type { SignInFlow } from "./sign-in-flow";
import { begin, names } from "./sign-in-forms";

/**
 * The card every team, hub and transfer invitation's email opens (`/invitations/accept`). The token
 * leaves the URL at once and waits in a sealed cookie with what the API said the invitation is; the
 * card (`/invitations/accept/continue`) reads it. Accept takes the person through sign-in, or a new
 * address through names, a code and how it signs in, and the role is given only then.
 */
const cookie = "invitation_flow";
// Through sign-in or sign-up, an email check included: half an hour.
const life = 1800;

/** Where each kind is accepted, and where the person lands, with what to say (by the role given). */
const kinds: Record<
  InvitationPreview["kind"],
  { api: ApiPath; lands: string; notice: (role: string) => string }
> = {
  team: {
    api: "/api/v1/invitations/team/accept",
    lands: "/manage/reports",
    notice: (role) => `team-joined-${role}`,
  },
  hub: {
    api: "/api/v1/hubs/invitations/accept",
    lands: "/home",
    notice: (role) => `hub-joined-${role}`,
  },
  transfer: {
    api: "/api/v1/hubs/transfers/accept",
    lands: "/manage/people",
    notice: () => "transfer-accepted",
  },
};

interface Waiting {
  token: string;
  /** What the API said it is; absent while it couldn't say (the card offers Try again). */
  preview?: InvitationPreview;
}
const keep = (waiting: Waiting) =>
  serverCookie(cookie, sealFlow({ ...waiting, issued: Date.now() }), life);
const drop = () => serverCookie(cookie, "", 0);

export async function waitingInvitation(): Promise<Waiting | null> {
  const sealed = (await readSealed(cookie, life * 1000)) as Partial<Waiting> | null;
  return typeof sealed?.token === "string" ? (sealed as Waiting) : null;
}

/** An emailed token: what it is goes in the cookie; one that isn't an open invitation is dropped. */
export async function openInvitation(request: Request, token: string) {
  const found = await formPost<InvitationPreview>(request, "/api/v1/invitations/preview", {
    token,
  });
  if (found.ok) return redirectResponse(invitationCard, [keep({ token, preview: found.data })]);
  // A used link says so: it works once.
  if (found.code === "invitation_accepted")
    return redirectResponse(`${invitationCard}?used=1`, [drop()]);
  return inviteOutcome(found) === "refused"
    ? redirectResponse(invitationCard, [drop()])
    : redirectResponse(`${invitationCard}?notice=invite-retry`, [keep({ token })]);
}

/**
 * Accept on the card. Signed in as the invited address, it is accepted now. Signed out, it waits as
 * a pending action that runs once the invited address signs in, or its new account is made.
 */
export async function acceptInvitation(request: Request, form: URLSearchParams) {
  const waiting = await waitingInvitation();
  const preview = waiting?.preview;
  if (!waiting || !preview) return redirectResponse(invitationCard);
  const kind = kinds[preview.kind];
  const session = await readSession();
  if (session) {
    const result = await formPost(request, kind.api, { token: waiting.token });
    if (result.ok)
      return redirectResponse(`${kind.lands}?notice=${kind.notice(preview.role)}`, [drop()]);
    if (inviteOutcome(result) === "refused") return redirectResponse(invitationCard, [drop()]);
    if (inviteOutcome(result) === "retry")
      return redirectResponse(`${invitationCard}?notice=invite-retry`);
  }
  const given = names(form);
  const named = "givenName" in given && given.givenName && given.familyName ? given : null;
  // The card checks both names before it sends them; without them, it's shown again.
  if (!preview.account && !named) return redirectResponse(invitationCard);
  const flow: SignInFlow = {
    intent: preview.account ? "sign-in" : "sign-up",
    email: preview.email,
    returnTo: kind.lands,
    purpose: "resume",
    issued: Date.now(),
    invited: true,
    ...(named ? { named: true } : {}),
  };
  const response = await begin(request, flow, invitationCard, named);
  // Refused (too many tries, an outage): back on the card, the invitation still waiting.
  if (response.headers.get("Location")?.startsWith(invitationCard)) return response;
  response.headers.append(
    "Set-Cookie",
    await pendingActionCookie({
      path: kind.api,
      body: { token: waiting.token },
      target: kind.lands,
      label: "accept the invitation",
      success: kind.notice(preview.role),
      owner: accountFingerprint(preview.email),
      issued: Date.now(),
    }),
  );
  // The card stays reachable from the code and set-up steps' Back.
  return response;
}
