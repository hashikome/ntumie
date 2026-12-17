# Service operations

Service admins and operators (moderators, in the product's words) sign in through
the sign-in service like everyone else, and hold separate product grants given
only by accepting a team invitation. The contract is
[service operations](../design-docs/service-operations.md). Apply all migrations
before starting the API and email worker.

## First admin

1. Deploy (or start locally). Startup makes the ntumie. account and queues the
   admin's invitation to its address, `admin@ntumie.link`; the email worker
   delivers it. No role is created by startup, and a restart sends nothing while
   the invitation waits. One that lapses unaccepted (7 days) is replaced at the
   next start.
2. Open **Set up your sign-in** in the email. The card shows the invitation;
   **Accept invitation** signs the account in (it confirms the address with a code
   and chooses a passkey or password the first time), and the admin role is given
   then. `/manage` opens.
3. Open **Manage → Invitations** to invite moderators. Each opens the same card
   from their email: a new address gives both names, confirms a code and chooses
   how it signs in; an account signs in. Invitations last 7 days.

The token is only in the emailed link's fragment; the card reads it once, and
opening the link grants nothing. A session for another account signs out from the
card first. Without JavaScript, paste the link on the opening page.

## Invite and manage operators

Only admins can open `/manage/invitations` to invite, resend or cancel operator
invitations and inspect queued/sent/failed/suppressed delivery state. Resending
extends expiry by 7 days and invalidates the old token. Multiple
operators are supported. There is no command to directly grant operator access.

The `/manage/team` tab lists current admins and operators. Open an operator's
account to **Remove operator access**. Their account stays
active; removal takes effect on the next privileged request. Restoring access
requires a fresh invitation and acceptance. Operators cannot administer another
operator or admin account. Admin suspension is unavailable through these tools.
Admin/operator mutations require a sign-in with a passkey or the authenticator (or a Confirm it's
you) within five minutes; otherwise the web sends the operator to sign in again and resumes the
waiting action once afterwards, preserving its operation ID and account binding.

Account suspension ends sessions, removes
applicable service authority and cancels pending incoming/authored invitations.
Reactivation never restores service authority.

## Emergency admin recovery

If the initial invitation expired, was declined, or no active admin remains,
use a trusted interactive deployment terminal to re-send the ntumie. account's admin invitation
(the one admin is that account; recovery never invites another address):

```bash
bun run --filter @ntumie/api admin:recover
```

In a compiled deployment workspace use `admin:recover:prod`. Run with the normal
database/mail secret inputs. Retype the ntumie. account's address to confirm. Bun filters pipe package streams, so the command
uses the controlling terminal for this prompt; unattended input is rejected. The command refuses
while an active admin exists, cancels older pending bootstrap invitations and
records the deployment authority. It never grants a role directly: the recipient
must complete the same verified acceptance flow. Each deliberate recovery
invocation issues a new invitation; inspect delivery before repeating it after
an uncertain result. Never delete bootstrap records to force a startup resend.

## Everyday operations

Open `/manage` and search the account table by full user ID, username, email or hub handle. Account detail
routes use immutable user IDs. Account pages
show identity, availability, active session count and operational authority.
They do not enumerate private collections. Each action shows its effect and
requires a reason and deliberate submission. Verification may resume that
submission once; network errors never trigger automatic retries.

- **Suspend account:** ends sessions, invalidates outstanding proofs and removes
  operator authority; hides the owned hub/content from others. Records and
  sharing settings remain. You cannot suspend yourself.
- **Reactivate account:** allows fresh sign-in. Existing public, link and shared access may
  return except where separate collection holds remain; old sessions/proofs
  and operator grants stay revoked.
- **End all sessions:** forces fresh sign-in without changing account availability.
  Using it on yourself signs you out too.
- **Hold distribution:** paste a public collection's ID address on `/manage/collections`.
  Inspect it with normal reader access, then hold its distribution to all
  non-owners, including shares, links and sections. The active owner can read
  and correct it. No private preview is retained for the operator.
- **Release hold:** restores only access permitted by the current read setting,
  shares, account state and any independent collection hold. It never makes a
  collection public. Review those consequences before confirming.
- **Set to Only people with access:** on the collection's page in
  `/manage/collections`, with a reason (spam, harmful content, owner request).
  It makes the collection private at once, whatever the owner's plan and even when
  it is held, and reads nothing inside it. Only the owner can
  open it wider again.

Owners and contributors correct content in the reader's Editing mode. Owners see a restriction notice and
the configured support link on their collection page. The hold's active record
remains independent of the audit history.

## Failures and review

A stale state returns 409. Reload, review current state and deliberately submit
a new action. A repeated operation ID with the identical payload returns its
original result; a changed payload conflicts. After a timeout the action may
have committed: inspect current state/audit before deciding to resubmit.
Expired recent authentication leads to signing in again; the original account's waiting action then
resumes once. A different account cannot resume it. See
[interrupted actions](../design-docs/sign-in.md#interrupted-actions). An expired/revoked session cannot use `/manage`.

Use `/manage/audit` Search for words or ID fragments shown in the rows, then narrow by
Action and From/To dates in your local timezone (UTC without JavaScript). Include
read events when investigating lookups/list visits. Pagination keeps a snapshot cutoff while audit reads themselves
are recorded. Lookups never store their searched email/handle in this history.
The audit records bounded reasons and immutable IDs, not free-text allegations,
credentials or content. Service operators cannot edit/delete audit entries.

The API maintenance task removes at most 1,000 operator events older than 365
days per minute. It never deletes current restrictions or grants. Invitation metadata expires in
bounded batches 30 days after invitation expiry; grants and the bootstrap record
remain independent of that cleanup. Authentication audit
is kept 90 days; hub audit is separate. Monitor database
health and maintenance failure signals using the existing observability runbook.
Audit persistence failure rolls back the protected action.

## Configuration and acceptance

For Resend, `EMAIL_FROM_ADDRESS` includes the sender display name as well as
the configured mailbox, for example `Ntumie <no-reply@your-domain.example>`.
The subject and body come from the Ntumie templates; the sender name comes
from this setting. Keep deployment/local sender configuration consistent.

API and web must share backend `API_PUBLIC_ORIGIN`, browser `WEB_ORIGIN`,
and the independent `WEB_SOURCE_SECRET`. Local origins use the same hostname
and scheme with API port 4004 and web port 3004; production ingress serves
both paths on one public origin. Never trust arbitrary forwarding
headers: configure only actual ingress addresses in the API/web proxy settings.
The web entry point overwrites read/form attribution; forms verify the browser
Origin before forwarding bounded JSON. The API independently checks Origin,
session, current grant and recent verification. Operator APIs need the cookie session and refuse a
request carrying an Authorization header.

Run `bun run verify`, `bun run test:browser` and (when entrypoints change)
`bun run test:dev` sequentially, using the existing disposable capture fixtures.
Never grant or suspend a real user for a test, reset developer data, or stop
shared services to simulate failure. Build in an isolated copy while a dev
server is using the working checkout. Local acceptance does not prove live
sender/domain, provider-webhook or deployment acceptance.
