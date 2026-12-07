# Shared Hashikome identity

Status: accepted direction; the integration is not built. The live app signs people in locally
(better-auth: email codes, user-verified passkeys, Google, optional TOTP and recovery codes;
[ADR-0035](../engineering-decisions/0035-passwordless-account-security.md)). The redesign's sign-in
(passkey first, password as the fallback, an authenticator app as the second step, recovery codes;
the cobalt redesign plan) is built on this direction. Delivery order is in
[PRODUCT.md](../../PRODUCT.md#5-delivery).

## The direction (Paul, 7 December 2026)

Recorded in the workspace's shared-identity plan, "Decisions (Paul, 7 December 2026)". It replaces
this document's earlier direction: an OIDC provider (better-auth in "nsauth") with single sign-on
across the company's products.

- **auth.hashikome.com (Zitadel) is Hashikome's identity provider; Ntumie is one of its clients.**
  Ntumie keeps its own sign-in screens. Ntumie's web talks only to Ntumie's API, as now; nothing in
  the browser calls auth. Ntumie's API calls auth server to server, over gRPC (Zitadel's v2 APIs),
  for everything about the account: checking a password, passkey or authenticator code, lockout,
  creating an account, confirming an email, resets. That logic lives once, in auth, not in Ntumie.
- **No single sign-on between products, ever.** Hashikome's products have their own identities and
  are not one brand's products, so a person signs in to Ntumie on its own. Single sign-on exists
  only for the company's internal tools (the handbook, later the admin panel), which share
  auth.hashikome.com's own sign-in screens. Ntumie never joins it.
- **One account behind the products, never branded.** A person is one user in auth: the same email
  and password work in every product they are given access to. Ntumie presents the account as its
  own and never calls it a Shikome Technology or Hashikome account. ntumie.link is its own domain,
  so a passkey made there works only on Ntumie. Who reaches which product is set in auth's admin
  panel.
- **No sign-in with an unconfirmed email.** Ntumie's sign-in sends a person whose email isn't
  confirmed to confirm it before the sign-in finishes, as auth's own login does. The redesign's
  "Confirm your email" step after sign-up is this step.
- **Open, to settle before Ntumie connects:** Zitadel checks credentials, lockout and policy itself,
  but the steps around those checks (is the email confirmed, is a second factor required, which
  step comes next) live in Zitadel's login app, not its API. The recommendation is a small sign-in
  service in `hashikome/auth` that holds those steps and that products' APIs call over the server's
  private network. Ntumie builds no copy of those steps of its own meanwhile.

## What stays Ntumie's

```text
auth.hashikome.com (Zitadel), called by Ntumie's API over gRPC
  owns: credentials (password, passkeys, authenticator, recovery codes), lockout,
        email confirmation and resets, the person's immutable user ID in auth
Ntumie
  owns: its sign-in screens, its local user ID and sessions, onboarding,
        hub ownership, collection policy, service-operator grants and all product data
```

1. **Local user IDs stay authoritative.** auth's immutable user ID links one to one to Ntumie's
   local user as an external identity. Primary and foreign keys keep the local UUIDv7 user ID.
2. **Product enrollment is explicit.** An account in auth does not enroll the person in Ntumie by
   itself. First use runs Ntumie's own sign-up and app-owned onboarding; the
   [people-and-hubs design](people-and-hubs.md) creates a hub only on first save, collection
   creation or receipt of a collection transfer.
3. **Sessions stay local.** auth checks who the person is; Ntumie issues and ends its own session.
4. **Authorization stays Ntumie's.** Hub ownership, collection policy and service-role grants
   resolve from Ntumie's state, never from anything auth holds.
5. **Accounts link only with proof.** An existing local account links to its auth user through a
   confirmed-email match or an explicit authenticated step; an unconfirmed email never takes over an
   account, and no duplicate identities are made.
6. **One boundary in the API.** Services consume `AuthUser` through `resolveSessionUser`; auth's
   client and the current better-auth types stay behind that boundary, and onboarding is callable
   from any sign-in path, so the move from local sign-in to auth changes no service.

Account disable or delete is a low-frequency signal from auth to Ntumie's API, authenticated, with
replay protection and recovery specified and tested in the integration plan; no message broker is
needed. Account email stays fixed (ADR-0041); nothing from auth silently changes it, and an email
change needs the dedicated identity-change policy first.

## Service-operator authority

[Service operations](service-operations.md) is implemented independently of auth. The initial admin
accepts a startup invitation; admins invite operators; every recipient explicitly consents and
verifies a fresh invitation-bound code. Grants use immutable local IDs. Account email is fixed;
suspension revokes applicable grants, sessions and pending invitations. Recovery requires a fresh
invitation; nothing from auth restores authority or grants private-content access.
