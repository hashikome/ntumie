# ADR-0080: Sign-in through the shared sign-in service; Ntumie keeps its sessions

**Status:** accepted 17 December 2026 (the owner's decisions of 13, 16 and 17 December 2026); built in
slice 4 of the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)); widened 18
December 2026, slice 5: deleting an account waits 30 days
([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)); widened 24 December 2026: the same
10-minute proof guards the actions that take something away or hand it over, the team's included
(which had five minutes and a sign-in round trip). Replaces
ADR-0004, 0010, 0033, 0035, 0039, 0040, 0041, 0044, 0046 and 0065, and the Google callback part of
[ADR-0036](0036-direct-backend-browser-routing.md).

## Context

Hashikome's products share one identity ([identity-sso](../design-docs/identity-sso.md)): one account
per person, one place for credentials, the same sign-in cards in every product. That service (auth,
on Zitadel) is live and its product contract is approved. Ntumie had built its own on better-auth:
six-digit email codes, Google, recovery codes, a fixed account email, self-deactivation and a 14-day
deletion grace period. Keeping both would mean two credential stores, two sets of emails and two
answers to "how do I sign in".

## Decision

**Credentials are the sign-in service's.** Email and its proof, passkeys, the password, the
authenticator, password reset and the account itself live there; Ntumie never stores or checks a
credential, and every notice about a credential change is the service's email. Ntumie calls the
service's product API from the backend only (`apps/api/src/signin/`), and the ID token it returns is
verified against the issuer before anyone is linked.

**People and sessions are Ntumie's.** A person is found by their account's subject
(`users.auth_subject`). A subject seen for the first time is linked once to the person with the
address it proved, if that person has no link yet (a team role they held doesn't come across; the
team is re-invited), or else becomes a new person through the app-owned onboarding; a link never
moves to another account. A subject whose account here was deleted and is still waiting for its
removal at the service (`pending_removals`) is refused (`sign_in_deleted`), so nobody comes back as
a new, empty person. A completed sign-in starts a
Ntumie session (table `user_sessions`, cookie `session`, the in-progress flow sealed in cookie
`signin`), which `resolveSessionUser` resolves to `AuthUser`, reading the account state in the same
query so a stopped account has no session. Every completed sign-in is audited once as
`security.sign_in.<way>`.

**An interrupted action resumes for its owner.** Something a signed-out person started (saving a
link, accepting an invitation) is kept while they sign in and completed afterwards, once, and only for
the account it belongs to; nothing typed is lost to an ended session.

**Changes need a recent proof.** A sign-in with a passkey or the authenticator, a new account's
set-up, or Confirm it's you (a passkey, the authenticator, or the password and then an emailed code),
lets that session change the
person's sign-in for 10 minutes and sets `verified_at`; a sign-in with the password alone never does.
The same proof, within the same 10 minutes, guards the actions that take something away or hand it
over: a hub's people, Hide and Delete hub, Delete both, removing someone's access, and every team
action. Without it the API answers `confirm_required` and the popup that asked shows Confirm it's you
as its own second step, then sends the action once (the prototype's popup); someone who signed in with
a password alone confirms on their first such action. One window for every proved action keeps the
rule one rule; five minutes for the team gained little over ten once both need the same proof.
The email is changed like any other credential, through the service, with a code to the new address.
Every credential change is audited and ends the person's other sessions.

**Deleting waits 30 days.** Leave Ntumie, with a recent proof, first needs every hub the person owns
handed over or deleted ([ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md)); the admin
can't leave. It signs the person out and stops the account (`inactive`); for 30 days they can still
sign in, are told their account is scheduled for deletion, and can cancel Leave. The admin's
Deactivate in Manage, with the same hand-over check, stops an account the same way, except that the
person can't sign in and only the admin reactivates it. Thirty days after either, Ntumie deletes its
data and removes the account at the service with `people/remove`, used for both: the removal is
queued in `pending_removals` in the deleting transaction and retried with a growing wait until the
service answers, which it does the same for an account already gone. The lifecycle and who may do
what is [ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md).

## Options considered

- **Keep better-auth beside the service** until every product moves: two credential stores and two
  sign-in experiences for no user benefit.
- **Hand sessions to the service too:** every request would depend on it; identity-sso keeps sessions
  local, so a sign-in service outage never signs anyone out.
- **The earlier choices**, kept briefly with why they changed: passwordless email codes and Google (the
  shared cards offer passkeys first, then a password and the authenticator); recovery codes (the
  service's reset and a second way in replace them); a fixed email (the service changes it safely);
  self-deactivation and a 14-day deletion window (the owner, at slice 4: "this is not social media";
  someone who wants a break hides their hub).
- **Delete at once** (slice 4's choice, reversed on 17 December 2026): a mistake, a takeover or an
  admin's single click could not be undone. Each product now runs its own people's lifecycle, and
  "the data belongs to the person, not the admin": deleting waits 30 days, during which Leave can be
  cancelled and a deactivation reversed by the admin, and a removal at the service that fails is
  retried instead of leaving an orphaned account there.

## Consequences

- One account works in every Hashikome product; Ntumie has no credential tables, code emails or
  Google settings.
- The service's contract is the boundary: a stand-in of it (`apps/api/test/fixtures/signin-fake.ts`)
  runs every test, and a rehearsal against auth's local stack precedes each release of this boundary.
- Deleting an account can't be undone once the 30 days are over; Download your data comes first in
  Leave Ntumie.
- The design is [sign-in](../design-docs/sign-in.md) and
  [identity and SSO](../design-docs/identity-sso.md); the security rules are
  [SECURITY.md](../SECURITY.md).
