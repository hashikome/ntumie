# Sign-in, sessions and Settings › Sign-in and security

Status: implemented. Decision: [ADR-0080](../engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md).
The shared direction is [identity-sso](identity-sso.md); the screens are the locked prototype's
(`prototypes/ntumie-redesign/h-document/`, `auth.js` and `settings.js`).

## Who keeps what

Hashikome's sign-in service (auth's product API in front of Zitadel) keeps every credential and
proof: the account's email and full name, passkeys, the password and its reset, the authenticator,
the codes that prove an address, and the notice email after each change. Ntumie never stores a
password, passkey secret, authenticator secret or code.

Ntumie keeps the person (`users`, linked by `users.auth_subject`, auth's numeric subject), its own
sessions (`user_sessions`), what it shows about each passkey (`sign_in_passkeys`: auth's ID, the
credential ID, a name, added and last used), when the password last changed, and all authorization:
hub roles, shares, the team's roles. Services consume `AuthUser`; nothing outside
`apps/api/src/signin/` and `apps/api/src/sessions/` sees auth's types.

## The contract

`apps/api/src/signin/client.ts` calls the service on the product's private network (`SIGNIN_URL`)
with the product's key (`SIGNIN_KEY`, at least 32 characters) and the visitor's address and agent.
`oidc.ts` is the product's OIDC application at auth (`SIGNIN_ISSUER`, `SIGNIN_CLIENT_ID`,
`SIGNIN_CLIENT_SECRET`): each sign-in starts an authorization with PKCE and state, and at `done` the
service hands back auth's callback URL, which Ntumie checks is its own
(`<public origin>/api/v1/auth/callback`) with the expected state before exchanging the code. The ID
token is verified with `jose` against the issuer's keys. The settings are all set or all absent
(`config.ts`); the key and the client secret take `_FILE` inputs. Without them sign-in answers
`sign_in_unavailable`. The tests run a stand-in of the whole contract
(`apps/api/test/fixtures/signin-fake.ts`).

## Signing in and creating an account

Each step is one JSON POST under `/api/v1/auth` (`sign-in.controller.ts`), posted by the web's cards
at `/sign-in` and `/sign-up` (`apps/web/src/lib/sign-in-forms.ts`):

- Sign in: `sign-in` (the email), then `passkey/options` and `passkey`, or `password` and, when the
  account has an authenticator, `totp`.
- Create an account: `sign-up` (the email and, from an invitation's card, both names), `code` and
  `code/resend` for the emailed code, then `setup/passkey/options` and `setup/passkey`, or
  `setup/password`, with the first and last name.
- Forgotten password: `reset` (auth emails a link), `reset/check`, `reset/complete`. A completed reset
  ends every other session of the person, here and at auth.
- `sign-out` ends the session here and at auth.

The sign-in under way travels in the `signin` cookie, sealed with the server's key for 15 minutes;
at `done` it is replaced by the `session` cookie. Over HTTPS both take the `__Host-` prefix and are
read only under that name (`@ntumie/config/cookies`). Every POST under `/api/v1/auth` is in the
`auth` request budget (30 a minute per source).

## Linking a person

At `done`, inside one transaction (`accounts.ts`, identity-sso rule 5): the person already linked to
that subject; else the person with that proved address and no subject yet, linked now; else a new
person, through the app-owned onboarding (`account-onboarding.ts`) with the two names as the display
name. A link never moves to another subject. On a first link of an existing person, a team role
doesn't carry over: the team is invited again. Set-up, reached right after the emailed code proved
the address, answers `waiting` when an active person with no subject yet owns a hub there; set-up then leaves out
its "Next: start your first collection" line, and they land on Your home with that hub, as a sign-in
does. A subject still queued in `pending_removals` (its
account here deleted, its removal at auth not yet done) is refused (`sign_in_deleted`). A person
whose account isn't active gets no session, and auth's session is ended (`sign_in_suspended`,
`sign_in_deactivated`); someone leaving gets a session that reads only their deletion (below).

The same transaction starts the session, records the passkey used (or its last use), sets
`last_login_at` and audits `security.sign_up` or `security.sign_in.<passkey|password|totp>`.

## Sessions

A session is a random token in the cookie whose SHA-256 hash `user_sessions` keeps, with auth's
session ID and refresh token (sealed). It lasts 7 days from its last renewal and is renewed at most
once a day while used (`sessions.ts`). The row alone decides this: the cookie keeps the browser's
longest lifetime (400 days), because most renewals happen on the web server's reads, whose answers
never reach the browser. `resolveSessionUser` (`common/guards/auth.guard.ts`) reads it
with the user's account state in one query; an ended or expired session, or an account that isn't
active, resolves to nobody. Requests authenticate by the cookie alone.

On the web, a page that needs a person reads the session through `requireSession` (`lib/session.ts`):
only a session the API answers 401 for sends them to sign in and back. One it couldn't read (too many
requests, an outage) shows the error page with the reason and a wait, so a signed-in person is never
asked to sign in because the API refused a read.

`verified_at` says when the person last proved themselves with more than a password: a sign-in with a
passkey or the authenticator, a new account's set-up, or a Confirm it's you. The actions that take
something away or hand it over need it within 10 minutes (`sessions/proof.ts`; otherwise
`confirm_required`): a hub's people (invite, resend, revoke, remove, leave, transfer and its cancel),
Hide hub, Delete hub, Delete both, removing someone's access to a collection (a share or an
invitation), and every action of the Ntumie team. The popup that asked then shows Confirm it's you as
its second step (`components/confirm-step.tsx`, through the JSON `/forms/confirm-*` steps) and sends
the action once more.

## Settings › Sign-in and security

`/api/v1/me/sign-in` (`sign-in-settings.controller.ts` and `.service.ts`) shows and changes the
sign-in. Changes need a fresh proof: the session keeps auth's flow for changes (`change_flow`,
sealed) and until when (`changes_until`, 10 minutes, auth's own window). A sign-in with a passkey, the
authenticator or a new account's set-up opens that window; a password alone never does.

Confirm it's you (`confirm/start`, then `confirm/passkey`, `confirm/totp`, or `confirm/password`
followed by `confirm/code`, the code auth emails) starts from an ID token refreshed at that moment
with the session's refresh token; a refused refresh ends the session. Its `confirmed` answer opens
the window and sets `verified_at`. When auth answers that the flow expired, Ntumie clears it and
answers `confirm_required`, and the dialog starts with Confirm it's you again.

The changes: `name` (first and last), `email` and `email/confirm` (the new address, then its code;
an address another Ntumie person holds is refused as a wrong code, so the step never says who holds
it), `passkeys/options`, `passkeys` and `passkeys/remove`, `password`, `authenticator/options`,
`authenticator` (on, or replacing the current one) and `authenticator/remove` (only with a passkey).
Removing the last way in is refused (`sign_in_last_way_in`). Every change is audited (`security.*`,
the catalogue in `packages/types/src/audit.ts`), emailed by auth, and ends the person's other
sessions. Opening the page while the window is open reconciles the passkey list with auth's.

The web draws each change as a dialog in the page (`/settings/security?change=…`), from the server so
it works without JavaScript, and upgrades it to a modal; the forms post to `/forms/settings-*`
(`apps/web/src/lib/settings-forms.ts`), passkey steps as JSON.

## Leaving Ntumie

`GET /api/v1/me/leave` lists the hubs to hand over first: every hub the person owns that isn't
being deleted. `POST /api/v1/me/leave` needs the window open, refuses while such a hub remains
(`hand_over_required`) or for the service's admin, then, under the authority lock, ends the person's
sessions and team role and the invitations addressed to them (those they sent stand, since they can
cancel), sets the account `inactive` (`self_deactivated`) with its deletion 30 days on, audits
`account.left`, and ends their session at auth. The web lands on `/left` ("Your account is scheduled
for deletion"). Their account at auth is untouched until the deletion.

Within the 30 days the person can sign in: the session reads only their deletion
(`GET /api/v1/auth/deletion`), Cancel deletion (`POST /api/v1/auth/deletion/cancel`, audited
`account.cancel_deletion`) and sign-out; cancelling makes the account active again, with no team
role. After 30 days the maintenance job deletes Ntumie's data and queues `people/remove`, retried
until auth answers ([the 30-day deletion](service-operations.md#the-30-day-deletion);
[ADR-0080](../engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md)). The
admin's Deactivate in Manage › Accounts ends in the same deletion.

## Interrupted actions

A form action whose session ended is kept
encrypted for 15 minutes and replayed once after the next sign-in, only for the same person (a keyed
fingerprint of the last signed-in email in the `last_account` cookie), then the person lands back where
they were with the result (`apps/web/src/lib/pending-action.ts`, `complete-sign-in.ts`; large ones
under [ADR-0051](../engineering-decisions/0051-durable-interrupted-actions.md)). An action the page's
script sends (Settings, Manage, the team's operations) is not kept: the person signs in again and
returns to the page.
