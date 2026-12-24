# Transactional Email

## Direction

Implemented: the templates below, an encrypted PostgreSQL outbox, a BullMQ relay and worker,
capture and Resend providers, and signed webhooks. Live sender/domain validation and live webhook
configuration are release acceptance work.

Resend is the transactional provider: the application needs only an HTTPS API, signed webhooks and
restricted secret files, with no SMTP to operate. Provider code stays behind an application adapter,
so switching providers does not change domain workflows.

Ntumie sends:

- service invitations (an admin's, and a moderator's from an admin; 7 days);
- hub invitations (a manager or editor; 7 days) and hub transfers;
- collection invitations from Manage access, to an account added at once or to an address without
  one (one email for both, with the owner's message; replies go to the owner);
- Contact support and feedback messages to the support inbox (replies go to the writer).

Sign-in mail is the sign-in service's, not Ntumie's: codes that prove an address, password reset
links and the notice after each sign-in change ([sign-in](sign-in.md)). Any other message kind needs
its own product workflow and template. The transactional channel is never used for marketing.

## Application Boundary

The API owns the provider-neutral interface in `src/email/provider.ts`:

```ts
interface EmailProvider {
  send(key: string, payload: DeliveryPayload, reference: string): Promise<string>;
}
```

Workflows enqueue email intent; they never call Resend directly.
Application-owned React Email templates and rendering live in a backend-owned
`packages/email`. Enqueue selects the approved template, renders HTML and plain
text, then encrypts the recipient and rendered message in the workflow's transaction.
The worker loads authoritative intent state from PostgreSQL, decrypts that
immutable payload and passes it to the provider adapter. Retries preserve the
same payload and idempotency key.

Providers do not own templates. Do not pass React components directly to the
Resend adapter or upload the authoritative templates into Resend. This keeps
template review, tests, retention behavior, and a future provider migration
inside the application boundary.

Template inputs:

- contain only the minimum values needed to render the approved message;
- never include recipient addresses because delivery metadata owns recipients;
- use opaque, expiring application URLs rather than raw record IDs (hubId,
  collectionId, and share IDs are immutable UUIDv7 values and must
  not leak into provider-visible URLs or tags);
- avoid names and hub details unless a reviewed message requires them;
- remain typed and discriminated so unsupported message kinds fail before
  provider delivery.

New email workflows must use the provider-neutral outbox, worker and an
environment-appropriate sender before they are exposed to users.

Use:

- a deterministic in-memory or restricted local-capture sender for automated
  tests and local development;
- the Resend adapter for deployed environments.

The local/test sender must not print invitation links, recipient addresses or
rendered email bodies to ordinary application logs.
The implemented capture sender exposes messages only through bounded in-memory
test assertions, with no HTTP or ordinary-log inspection path.

## Delivery Workflow

Use a PostgreSQL outbox so API requests do not depend on synchronous email
delivery:

1. run the workflow's mutation in the request transaction;
2. render the approved React Email template into HTML and plain text;
3. encrypt and append email intent in that same transaction, then commit;
4. let the outbox relay publish a BullMQ job containing only the outbox ID;
5. let the worker claim authoritative delivery state and decrypt the payload;
6. send the rendered message through the environment-selected provider with an
   idempotency key;
7. record the provider message ID and send result;
8. process signed Resend webhooks idempotently;
9. update delivery, bounce, complaint, delay, failure, and suppression status.

**The daily share.** Every Hashikome product and the sign-in service send from one
Resend account, whose free plan allows 100 emails a day (the division is in the
workspace's `backlog/messaging-delivery.md`). Ntumie's mail draws on `EMAIL_DAILY_SHARE` a day, 20 by default, per UTC day (`email/daily-share.ts`, the
counts in `request_budgets`). Contact support and feedback keep 5 of it: they send at once
and never wait behind invitations, and past 5 a day they are refused (`support_limit`,
"Try again tomorrow"). Invitations take the rest (`email_outbox.counted`), each charged
once however many delivery tries (`email_outbox.charged_at`); past it an invitation
waits in the outbox until 00:00 UTC. Each account may also send at most 10 sharing emails (new people,
invitations, role changes) per UTC day (`invitation_limit`); past that nothing is queued and the person is asked to try
again tomorrow. Contact support also allows 3 messages a day per source (the
`support` request budget), so no single source can spend the day's support reserve.

Email and link-metadata lookups use durable PostgreSQL intent and BullMQ
dispatch; exports are synchronous and do not queue. Run delivery in a separate worker process
built from the API image. Scale the worker independently or split specialized
workers only when measured load or failure isolation justifies it.

Do not place recipient addresses, subject lines, template variables, or
rendered content in Redis job payloads. Queue only the email-outbox ID or
another purpose-limited opaque reference.

## Templates And Rendering

`packages/email` is backend-owned and provider-neutral. Every template takes typed inputs validated
before render and returns a subject, HTML and plain text through one layout (`layout.tsx`):

- **service invitation** (`renderServiceInvitation`): an admin's or a moderator's role, with its
  expiry and a link to the invitation. Opening it grants nothing: the invited address signs in, or
  creates its account with an emailed code from the sign-in service, then accepts.
- **hub invitation** (`renderHubInvitation`) and **hub transfer** (`renderHubTransfer`): a manager or
  editor role, or the hub offered to a manager, accepted signed in as the invited address.
- **collection invitation** (`renderCollectionInvitation`): a collection shared as a reader or a
  contributor, with the person's own message and the collection's address (for an account) or a
  `/c/invite#token=…` link (for an address without one); it lasts 7 days. The link carries no
  authentication proof: accepting needs the invited address's own session.
- **support message** (`renderSupportMessage`): a Contact support or feedback message to the support
  inbox, with the writer's address and username when known.

The layout sets no background or text colour, so the mail app's light or dark theme applies, and marks
secondary text by size. Subjects carry no personal or sensitive data. Only the focused React Email
components and renderer used at runtime are imported, never the preview/CLI package. Each template's
tests prove both formats, its required links and wording, and no missing placeholder values.
Delivery tests prove sensitive content stays out of ordinary logs, Redis payloads and external
telemetry ([observability](observability.md)).

### Shared footer

Every email uses the shared footer from the workspace
email standard (`templates/email.md`): who it was sent to and why, a
purpose-specific unexpected-message prompt, “Need help? Contact support.” with “Contact
support” linking Help's contact form, `/help/contact` (the plain text writes the address after it;
the support inbox's own email leaves the line out), then the
sign-off: the `ntumie.` wordmark, the product's site (the origin of
`EMAIL_SUPPORT_URL`), then “© <year> Shikome Technology Limited, Dar es Salaam,
Tanzania.”, so every email shows where it came from. The copyright names the company, never the
product, and the slogan stays out of emails. Each invitation says what ignoring it does
("If you don't want to, ignore it: nothing changes unless you accept."), in its HTML and plain text
alike.

Links sit on their words: support is a link on “Visit support”, since help is
wanted on the device the reader is on, and the invitation's one-time link stays
behind its button. Only the sign-off writes an address out, the product's site.
The plain text writes every address after its words. The
support link uses
`EMAIL_SUPPORT_URL`, Help's Contact support page (`/help/contact`). Emails never
write the address out; the sender is a named address (`Ntumie
<ntumie@notify.ntumie.link>`, never `no-reply`), and every email's Reply-To is
`SUPPORT_EMAIL`, so clicking Reply reaches support (the worker requires it when
sending through Resend). One setting serves the worker, the API's Contact support
and the address the web's legal pages give.

## Contact support

Help's Contact support form and the public footer's Send feedback popup post
`POST /api/v1/support` (`apps/api/src/modules/support`), open signed in or out:
`{ kind?, email?, message }`, `kind` `support` (the default) or `feedback`, the
message 1–2,000 characters. Signed out, `email` is where the answer goes:
required for support, optional for feedback (sent without one, the email says
there is no address to answer); signed in, it is ignored and the account's own
email is used. The API renders the
`support-message` template and enqueues it through the email outbox to the
`SUPPORT_EMAIL` inbox with Reply-To set to the writer, so a reply from the inbox
answers them; nothing else is kept. Such mail is never suppressed: a bounce or
complaint recorded against the support inbox never silences Contact support.
Without `SUPPORT_EMAIL` the request fails with `service_unavailable`; a success
is `202 Accepted`. The request budget gives it its own `support` scope, 3 per
minute per visitor.
Web footers use the separate About/navigation contract in the
[interface system](web-interface-system.md).

## Idempotency

Every send must have an application-owned idempotency key. Do not include raw
user, hub, collection, or share IDs in provider-visible idempotency keys.
Use a random outbox-message ID or a purpose-limited opaque reference.

Resend retains idempotency keys for a limited window. Keep the durable
deduplication state in PostgreSQL so retries remain safe beyond the provider
window.

Delivery has an external side effect and cannot be made atomic with a database
transaction. Use an exclusive, expiring database claim so concurrent deliveries
cannot both send; recover stale claims after crashes. Keep provider-send failure
separate from failure to record provider success. The latter retries bookkeeping
with the same idempotency key, not a new message. Do not claim exactly-once
delivery beyond the provider's deduplication window.

The queue adapter owns bounded connection/retry/shutdown behavior. Versioned
jobs carry only opaque delivery references and approved correlation context.
Malformed known jobs fail terminally; unknown versions remain recoverable across
rolling upgrades. Prove duplicate delivery, Redis loss/recovery, worker death,
poison jobs, and retry exhaustion against isolated real services.

## Domain And Deliverability

Use a dedicated sending subdomain such as:

```txt
notify.example.com
```

Configure and verify SPF, DKIM, and DMARC (starting with a monitoring policy and
tightening after validation), plus a monitored reply-to or support address.
Using a subdomain isolates transactional sending reputation from other domain
mail.

Production sending-domain verification and DNS rollout can finish during
deployment preparation. The Resend adapter and queued delivery path are
implemented.

## Webhooks

The API webhook endpoint is:

```txt
POST /api/v1/webhooks/resend
```

Requirements:

- verify the Resend webhook signature against the raw request body (the route is mounted
  before the body parsers in `app.setup.ts`);
- reject invalid signatures;
- process webhook deliveries idempotently because providers retry;
- retain only fields required for delivery state and support;
- avoid logging webhook payloads;
- alert on sustained webhook failures.

Subscribe initially to `email.sent`, `email.delivered`, `email.delivery_delayed`,
`email.bounced`, `email.complained`, `email.failed`, and `email.suppressed`.

Disable open and click tracking unless there is a concrete product requirement.
They add privacy considerations and are not needed for invitations.

## Privacy

Email delivery necessarily sends recipient addresses and rendered message
content to Resend. Treat Resend as a processor of personal data and review its
data-processing agreement before production.

Minimize provider-visible data:

- use templates with the smallest necessary variable set;
- do not put personal or sensitive data in subjects;
- link users back to the authenticated application for sensitive details;
- do not include user, hub, collection or resource IDs in provider tags or
  idempotency keys; the opaque outbox UUID is a delivery-only correlation tag;
- do not emit recipient addresses, subjects, template variables, or webhook
  payloads into external telemetry.

### Delivery and retention

PostgreSQL owns delivery truth. BullMQ jobs contain only `{ id }`, named `email-v1` in a configured
namespace. The worker (from the API image) republishes eligible intents every second, so Redis loss
does not lose mail. An atomic claim with a random fencing token and a 30-second lease prevents
concurrent sends. Provider requests time out after five seconds; retries use one immutable rendered
payload and opaque idempotency key, with backoff up to a minute. Five failures are terminal. A
failure to record success leaves the lease for recovery with the same key; no new message is made.
Resend deduplicates for [24 hours](https://resend.com/changelog/idempotency-keys/); exactly-once
external delivery is not claimed.

The rendered payload is encrypted (AES-256-GCM, a key derived from the server's key) in pending rows
only, erased on any terminal outcome, on expiry, or when a newer message for the same purpose
replaces it. Rotating the server's key makes waiting mail unreadable; it fails closed. Delivery and
webhook metadata last 30 days, authentication audit 90 days (`email/delivery.ts` `maintain`).
Suppression keeps only an HMAC of the recipient, under `EMAIL_SUPPRESSION_SECRET`, until operator
review; no raw recipient is kept in suppression or delivery metadata. The capture provider is
memory-only, bounded to 100 messages, for injected tests, never logged or exposed over HTTP.

The raw-body `/api/v1/webhooks/resend` route verifies Svix signatures within a five-minute timestamp
window before parsing. Event IDs deduplicate; complaint, suppression and bounce outcomes never regress
when events arrive out of order. Each send carries a `delivery_id` tag holding only the opaque outbox
UUID, echoed in signed events' [`data.tags`](https://github.com/resend/resend-openapi/blob/main/resend.yaml),
so a receipt correlates after the payload is erased. Receipt and suppression commit together; a signed
early receipt stops pending retries. Conflicting provider IDs, unattempted deliveries and unknown
references are never acknowledged as handled: events without tags fall back to a known provider ID,
and unknown IDs get 503 for retry.

## Secrets

Store `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_SUPPRESSION_SECRET`, and sending-domain
configuration. Provide credentials to the API or email worker through the
deployment's restricted `_FILE` secret contract
(`docs/design-docs/infra-deployment.md`). Do not bake them into images, source
control, or external telemetry.

`EMAIL_SUPPRESSION_SECRET` is a stable, independent HMAC key of at least 32
characters, required in production. Preserve it across rotation of the server's key
and database restore; changing it requires an explicit suppression rekey/import.

## Alternatives

Re-evaluate the provider when delivery volume or pricing materially changes,
regional data-handling requirements change, support or deliverability does not
meet requirements, or the product needs advanced inbound mail, marketing
automation, or dedicated IP controls. Likely alternatives are Postmark for a
strongly transactional focus and Amazon SES when cost optimization justifies the
additional operational overhead.
