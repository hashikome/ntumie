# Shared Hashikome identity

Status: accepted direction, built: Ntumie signs people in through Hashikome's sign-in service
([sign-in](sign-in.md), [ADR-0080](../engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md)):
a passkey first, a password as the fallback, an authenticator app as the second step. Delivery
order is in [PRODUCT.md](../../PRODUCT.md#5-delivery).

## The direction (Paul, 7 December 2026)

Recorded in the workspace's shared-identity plan, "Decisions (Paul, 7 December 2026)".

- **auth.hashikome.com (Zitadel) is Hashikome's identity provider; Ntumie is one of its clients.**
  Ntumie keeps its own sign-in screens. Ntumie's web talks only to Ntumie's API; nothing in the
  browser calls auth. Ntumie's API calls auth's sign-in service server to server, on the private
  network, for everything about the account: checking a password, passkey or authenticator code,
  lockout, creating an account, confirming an email, resets and changes. That logic lives once, in
  auth, not in Ntumie.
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
  confirmed to confirm it before the sign-in finishes, as auth's own login does; sign-up's emailed
  code is this step.
- **The sign-in service holds the steps.** Zitadel checks credentials, lockout and policy; the steps
  around them (is the email confirmed, is a second factor required, which step comes next) live in
  a small sign-in service in `hashikome/auth` that products' APIs call over the private network.
  Ntumie keeps no copy of those steps.

## What stays Ntumie's

```text
auth.hashikome.com (Zitadel), through its sign-in service, called by Ntumie's API
  owns: credentials (password, passkeys, authenticator), lockout, the account's email and
        full name, email confirmation, resets and change notices, the person's immutable
        user ID in auth
Ntumie
  owns: its sign-in screens, its local user ID and sessions, onboarding,
        hub ownership, collection policy, the Ntumie team's roles and all product data
```

1. **Local user IDs stay authoritative.** auth's immutable user ID links one to one to Ntumie's
   local user as an external identity. Primary and foreign keys keep the local UUIDv7 user ID.
2. **Product enrollment is explicit.** An account in auth does not enroll the person in Ntumie by
   itself. First use runs Ntumie's own sign-up and app-owned onboarding; the
   [people-and-hubs design](people-and-hubs.md) creates a hub only with the first collection.
3. **Sessions stay local.** auth checks who the person is; Ntumie issues and ends its own session.
4. **Authorization stays Ntumie's.** Hub ownership, collection policy and team roles
   resolve from Ntumie's state, never from anything auth holds.
5. **Accounts link only with proof.** An existing local account links to its auth user through a
   confirmed-email match or an explicit authenticated step; an unconfirmed email never takes over an
   account, and no duplicate identities are made.
6. **One boundary in the API.** Services consume `AuthUser` through `resolveSessionUser`; auth's
   client and types stay in `apps/api/src/signin/`, and onboarding is callable from any sign-in path.

Changes to the account start in Ntumie: Settings changes the name, email and credentials through the
sign-in service; 30 days after Leave Ntumie or the admin's Deactivate, Ntumie deletes its own data
and removes the person there with `people/remove`, retried until it answers. Nothing from auth
changes a Ntumie person by itself.

## The Ntumie team's authority

[Service operations](service-operations.md) is Ntumie's own. The first admin's invitation goes out
only from the server (`admin:bootstrap-admin EMAIL`); admins invite managers and moderators; each invited address signs
in, or creates its account, through the sign-in service, then accepts. Team roles use immutable local
IDs. Suspension revokes the team role, sessions and pending invitations; a first link of an existing
person brings no team role across. Nothing from auth restores authority or grants private-content access.
