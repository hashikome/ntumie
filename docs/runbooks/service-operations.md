# Service operations

The Ntumie team (one admin, managers, moderators) signs in through the sign-in service like everyone
else and holds its role only by accepting a team invitation. The contract is
[service operations](../design-docs/service-operations.md); the decision is
[ADR-0081](../engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md). Apply all
migrations before starting the API and email worker.

## The first admin, and moving the role

Ntumie runs without an admin, and says so: the startup log (`admin.missing`), `GET /api/v1/status`
(`admin: "missing"`) and `bun run --filter @ntumie/api admin:status`, which prints the admin or
"no admin: run bootstrap-admin EMAIL". From a trusted interactive terminal with the normal database
and mail secret inputs:

```bash
bun run --filter @ntumie/api admin:bootstrap-admin admin@example.com
```

Type the address again to confirm. It invites that address to be the admin (7 days), only while
nobody is; running it again sends a new invitation and the old link stops working. It never grants
a role: the recipient opens **Set up your sign-in** in the email, and the card's **Continue to
Ntumie** signs the account in (a new address gives both names, confirms an emailed code and chooses
a passkey or password). The admin role is given then, and the ntumie. hub and its guides are made,
owned by them. `/manage` opens.

To give the role to someone else, first invite them to the team in Manage › Team and let them set up
their sign-in, then:

```bash
bun run --filter @ntumie/api admin:transfer-admin next@example.com
```

Type the address again. The role and the ntumie. hub move to them; the old admin stays on the team
as a manager, keeps the invitations they sent, and is signed out. It refuses, saying why, when there
is no admin yet, no account uses the address, they aren't on the team, their account isn't active, or
they haven't set up their sign-in. In a compiled deployment workspace use the `:prod` variants
(`admin:status:prod`, `admin:bootstrap-admin:prod`, `admin:transfer-admin:prod`). Bun filters pipe
package streams, so both commands use the controlling terminal for the prompt and refuse unattended
input. Both are audited with the terminal's `user@host`.

## Inviting the team

Open **Manage › Platform › Team** (managers and the admin). **Invite** at the top right takes an
address and a role below yours: the admin invites managers and moderators, a manager moderators.
The invitee gets **Accept invitation** by email; the card's button is **Continue to Ntumie**, and
the role is given once they are signed in as that address. Invitations last 7 days; **Resend**
starts the 7 days again and the earlier link stops working; **Revoke** ends it. Expired and revoked invitations
stay listed for 30 days, with Resend only.

On the team list, the admin opens a person's row and uses **Change role** (Moderator or Manager), at once.
**Remove** (someone below you) asks for a reason; it takes only their team role and the team
invitations they sent and were sent. Their account is untouched; only a new invitation brings them back.

Every team action needs a sign-in within five minutes (a passkey or the authenticator, or Confirm
it's you); otherwise the web asks you to sign in again and runs the waiting action once afterwards.

## Everyday work

- **Reports** (Manage › Service › Reports, everyone on the team): open what was reported as the
  public sees it, then Hold (a collection), Hold hub, Hide comment, Dismiss, or pass a hub's report
  on (a moderator to a manager, a manager to the admin). Each asks for a reason.
- **Holds** (everyone on the team): Search narrows the held list; paste a collection's `/c/<id>`
  address or ID and a public collection in an open hub that isn't held shows as a row. Open it and
  Hold with a reason; a held row keeps what the public saw. Open a held row to Release it. The owner sees the hold's reason.
- **Hubs** (managers and the admin): search by name, handle, owner or ID, or filter by Status; Hold hub or Release
  hub. For a held hub whose owner is gone or abusive, the admin hands it over to one of its managers
  or editors, or closes it (deleted with its content after 30 days unless reopened).
- **Accounts** (managers and the admin, below your rank): search by ID, name, username, email or a
  hub handle; open the row in place; its one row of actions is Sign out, Verify identity, Suspend
  (or Lift the suspension) and, for the admin, Deactivate (or Reactivate). Each asks for a reason.
  Resetting a sign-in or changing an email is done in the sign-in service's console, never here.

A stale state answers 409: reload, review, and act again. After a timeout the action may have
committed: check the row or the Audit log before acting again. A repeated action with the same
operation ID returns its first result.

## Verify identity

Use it when someone who lost their way in writes to support **from the account's address**. Ask them
for three answers: when they joined (month and year), the name of one of their private collections,
and either the email of the person they last shared with or the whole address of the last link they
saved in a private collection. In Accounts, open their row, press **Verify identity**, type the
answers as they wrote them, and give a reason (the support conversation, say).

You see only how many matched, never their records or which answer was wrong. Two of three is
enough (with no private collection, the other two must both match); then reset their sign-in in the
sign-in service's console. Each account allows 3 checks a day and 5 a week; with none left, the
button says so. Each check is in the Audit log with its count and reason, never the answers.

A suspended person can't sign in to leave Ntumie. If they ask support to delete their account,
verify it's them, then the admin deactivates it; it is deleted 30 days later.

## The 30-day deletion

Leave Ntumie (the person's) and Deactivate (the admin's) both schedule the deletion 30 days on; the
row in Accounts shows the date (Leaving or Deactivated). Within the 30 days the person can sign in
and cancel Leave; only the admin reactivates a deactivated account.

The API's maintenance runs every minute: it deletes up to 25 accounts whose date has passed
(`account.deleted` in the Audit log, actor the deployment, authority `account-maintenance`;
telemetry `accounts.deleted`; one that fails is `accounts.deletion_failed`, warn, and is tried again
next run while the others go on), then removes queued accounts at the sign-in service with
`people/remove`. A removal that fails is retried with a growing wait (2, 4, 8 minutes, up to a day)
and reported as `accounts.removal_retried` (warn, with the attempt count). Until it succeeds a
sign-in with that account is refused (`sign_in_deleted`). With no sign-in service configured the
queue waits silently. A failure anywhere in the run is reported as `budget.maintenance_failed` and
the rest of that minute's run is skipped.

To see what is waiting, read the queue in Ntumie's database (it holds only auth's subjects, no
personal data):

```sql
SELECT auth_subject, attempts, next_attempt_at, created_at
FROM pending_removals ORDER BY next_attempt_at;
```

A row with many attempts means the sign-in service keeps refusing: check its health and Ntumie's
sign-in settings. Never delete a row by hand while the account still exists at auth, since that would
let the person sign in again as a new, empty account.

## Audit and retention

Open **Manage › Audit log**. The admin reads all the team's events and the team's sign-ins; a manager
Accounts, Hubs, Holds, Reports and Team actions; a moderator Hubs, Holds and Reports actions; each
their own. Search matches the words or ID fragments shown in the rows; narrow by Action and From/To
dates in your local time. Team actions keep the reason and a two-letter country, never an address or
device. Owners and hub managers see the team's actions on what is theirs as "The Ntumie team".
Nobody on the team can edit or delete audit entries.

The API's maintenance deletes team events older than two years (730 days), at most 1,000 a minute,
and team invitations 30 days after they lapse; sign-in and security events are kept 90 days. Cleanup
never lifts a suspension or a hold. An audit write that fails rolls back its action.

## Configuration and acceptance

For Resend, `EMAIL_FROM_ADDRESS` includes the sender display name as well as
the configured mailbox, for example `Ntumie <no-reply@your-domain.example>`.
The subject and body come from the Ntumie templates; the sender name comes
from this setting. Keep deployment/local sender configuration consistent.

API and web must share backend `API_PUBLIC_ORIGIN`, browser `WEB_ORIGIN`,
and the independent `WEB_SOURCE_SECRET`. Local origins are `http://ntumie.localhost:4004` (API)
and `http://ntumie.localhost:3004` (web); production ingress serves both paths on one public origin.
Never trust arbitrary forwarding headers: configure only actual ingress addresses in the API/web
proxy settings (the country kept with team actions is taken only from a trusted proxy). The web
entry point overwrites read/form attribution; forms verify the browser Origin before forwarding
bounded JSON. The API independently checks Origin, session, current team role and recent
verification. Team APIs need the cookie session and refuse a request carrying an Authorization
header.

Run `bun run verify`, `bun run api:test:e2e` and `bun run test:browser` sequentially, using the
existing disposable capture fixtures. Never give a real person a team role or suspend them for a
test, reset developer data, or stop shared services to simulate failure. Local acceptance does not
prove live sender/domain, provider-webhook or deployment acceptance.
