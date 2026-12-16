# ADR-0080: Sign-in through the shared sign-in service; Ntumie keeps its sessions

**Status:** accepted 17 December 2026 (the owner's decisions of 13, 16 and 17 December 2026); built in
slice 4 of the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)). Replaces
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
address it proved, if that person has no link yet (their operator and admin grants don't come across;
the team is re-invited), or else becomes a new person through the app-owned onboarding; a link never
moves to another account. A completed sign-in starts a
Ntumie session (table `user_sessions`, cookie `session`, the in-progress flow sealed in cookie
`signin`), which `resolveSessionUser` resolves to `AuthUser`, reading the account state in the same
query so a stopped account has no session. Every completed sign-in is audited once as
`security.sign_in.<way>`.

**An interrupted action resumes for its owner.** Something a signed-out person started (saving a
link, accepting an invitation) is kept while they sign in and completed afterwards, once, and only for
the account it belongs to; nothing typed is lost to an ended session.

**Changes need a recent proof.** A sign-in with a passkey or the authenticator, or Confirm it's you
(a passkey, the authenticator, or the password and then an emailed code), lets that session change the
person's sign-in for 10 minutes and sets `verified_at`; a sign-in with the password alone never does.
The email is changed like any other credential, through the service, with a code to the new address.
Every credential change is audited and ends the person's other sessions.

**Leaving is deletion, at once.** There is no deactivating and no grace period. Leave Ntumie, with a
recent proof, first needs the hubs the person owns that have managers or editors handed over or
deleted ([ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md)); the admin can't leave. Then
Ntumie's data is deleted and the account at the service. An admin's Delete account in Manage does the
same for another person.

## Options considered

- **Keep better-auth beside the service** until every product moves: two credential stores and two
  sign-in experiences for no user benefit.
- **Hand sessions to the service too:** every request would depend on it; identity-sso keeps sessions
  local, so a sign-in service outage never signs anyone out.
- **The earlier choices**, kept briefly with why they changed: passwordless email codes and Google (the
  shared cards offer passkeys first, then a password and the authenticator); recovery codes (the
  service's reset and a second way in replace them); a fixed email (the service changes it safely);
  self-deactivation and a 14-day deletion window (the owner: "this is not social media"; someone who
  wants a break hides their hub).

## Consequences

- One account works in every Hashikome product; Ntumie has no credential tables, code emails or
  Google settings.
- The service's contract is the boundary: a stand-in of it (`apps/api/test/fixtures/signin-fake.ts`)
  runs every test, and a rehearsal against auth's local stack precedes each release of this boundary.
- Deleting an account can't be undone; Download your data comes first in Leave Ntumie.
- The design is [sign-in](../design-docs/sign-in.md) and
  [identity and SSO](../design-docs/identity-sso.md); the security rules are
  [SECURITY.md](../SECURITY.md).
