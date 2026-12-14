# Transactional Email

## Direction

Implementation status: code and invitation templates, transaction-scoped auth,
encrypted PostgreSQL outbox, BullMQ relay/worker, capture and Resend providers,
and signed webhooks are implemented locally. See the
[integration contract](auth-delivery-integration.md) for endpoints, evidence and
retention. Live sender/domain validation and live webhook
configuration remain separate acceptance work; no live sending is claimed.

Use Resend as the initial transactional-email provider. It fits the
Hashikome deployment model because the application only needs an HTTPS
API, signed webhooks, and restricted deployment secret files — no outbound SMTP
infrastructure to operate. Keep provider-specific code behind an application
adapter so switching providers does not change domain workflows.

Implemented messages:

- sign-in codes, including first-link and protected-action confirmation purposes;
- account deactivation/deletion and eligible recovery codes;
- service admin/operator invitations and their acceptance codes;
- collection invitations from Manage access, to an account added at once or to an
  address without one (one email for both, with the owner's message; replies go to
  the owner);
- Contact support and feedback messages to the support inbox (replies go to the
  writer).

Other message kinds require their own product workflow and template work:

- account-security notification;
- high-priority operational alert when explicitly configured.

Do not use the transactional channel for marketing.

## Authentication Boundary

better-auth owns credentials, sessions, and verification primitives (see
`AGENTS.md`). The product does **not** re-implement verification or OTP
primitives. better-auth **mints**, hashes and consumes the OTP; the application
binds verification to the app-owned sign-in, invitation or account-action workflow. The outbox + Resend adapter deliver the library-issued code.

Concretely, better-auth's OTP send callbacks receive the code from
better-auth and enqueue an application email-outbox intent. They never call the
Resend SDK directly and never construct their own tokens. When the shared company identity
identity provider (nsauth) exists, verification delivery may move
behind the SSO boundary (`docs/design-docs/identity-sso.md`); this adapter is
the seam that makes that migration a delivery-path change, not a workflow
change.

## Application Boundary

The API owns the provider-neutral interface in `src/email/provider.ts`:

```ts
interface EmailProvider {
  send(key: string, payload: DeliveryPayload, reference: string): Promise<string>;
}
```

Auth callbacks enqueue email intent; they do not call Resend directly.
Application-owned React Email templates and rendering live in a backend-owned
`packages/email`. Enqueue selects the approved template, renders HTML and plain
text, then encrypts the recipient and rendered message in the auth transaction.
The worker loads authoritative intent state from PostgreSQL, decrypts that
immutable payload and passes it to the provider adapter. Retries preserve the
same payload and idempotency key. Sharing notifications are not yet wired.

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

The local/test sender must not print verification links, reset links, OTPs,
recipient addresses, or rendered email bodies to ordinary application logs.
The implemented capture sender exposes messages only through bounded in-memory
test assertions, with no HTTP or ordinary-log inspection path.

## Delivery Workflow

Use a PostgreSQL outbox so API requests do not depend on synchronous email
delivery:

1. process the auth mutation through better-auth in the request transaction;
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
workspace's `backlog/messaging-delivery.md`). Ntumie's mail other than codes
draws on `EMAIL_DAILY_SHARE` a day, 20 by default, per UTC day (`email/daily-share.ts`, the
counts in `request_budgets`). Contact support and feedback keep 5 of it: they send at once
and never wait behind invitations, and past 5 a day they are refused (`support_limit`,
"Try again tomorrow"). Collection invitations take the rest (`email_outbox.counted`), each charged
once however many delivery tries (`email_outbox.charged_at`); past it an invitation
waits in the outbox until 00:00 UTC. Sign-in and verification codes are
never counted or held, and nothing else can spend the allowance they depend on. Each account may also send at most 10 sharing emails (new people,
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

`packages/email` is backend-owned and provider-neutral. All code-bearing
messages render through one shared base (`code-email.tsx`) so the layout and
warning language never drift between purposes, and **every code email carries
the code only, with no direct authentication link**. Built
templates (typed inputs, validated before render, HTML + plain text, subject
never carries the code):

- **verification code** (`renderVerificationCode`) — purpose-specific subject,
  inbox preview and body for sign-in, saving a first link, continuing, resuming
  after session expiry, confirming a sensitive action, and invitation acceptance.
  Resends retain the same purpose. All variants share the code layout and warning.
- **service invitation** (`renderServiceInvitation`) — an English invitation to
  review an admin or operator role, with its expiry and a review URL. Opening
  the link grants no role; acceptance requires a fresh invitation-bound email
  code. It uses the shared email footer but carries no authentication proof.
- **collection invitation** (`renderCollectionInvitation`) — a collection shared as
  a reader or a contributor, with the person's own message and the collection's
  address (for an account) or a `/c/invite#token=…` link (for an address without
  one); the invitation lasts 30 days. The link carries no authentication proof:
  accepting needs the invited address's own verified session.
- **support message** (`renderSupportMessage`) — a Contact support or feedback
  message to the support inbox, with the writer's address and username when known.
- **Retained, inactive: email-change confirmation** (`renderEmailChangeConfirmation`) — to the
  **current** address, naming the target address; step one of the
  retired double-verified account-email change
  ([identity-and-handles.md](identity-and-handles.md)). Ignoring it changes
  nothing.
- **Retained, inactive: new-email verification** (`renderNewEmailVerification`) — to the **new**
  address in the retired workflow. Neither template has a current public issuer
  or completion route (ADR-0041).

Password reset
is not a product feature; sign-in uses mailbox codes.

**Visual direction (decided):** Substack-style minimal transactional layout —
the lowercase `ntumie.` wordmark (text, no image logo), one large
letter-spaced code, a short validity line, one bold "do not share" warning, then a muted footer with the
support route. Use a neutral near-black palette; the web theme is not an email rendering contract.

Each render returns an application-owned subject, HTML body, and plain-text
body. Keep subjects free of personal or sensitive data. Use conservative
email-client-compatible layout and inline styles.

Every code template:

- accepts an explicit supported locale and renders matching language metadata,
  subject, preview, body copy, actions, and expiry units;
- includes a configured HTTPS support route for unexpected-message recovery;
- includes viewport metadata and conservative narrow-client adaptations;
- validates HTTPS support URLs, code shape, expiry bounds and purpose-specific
  values before rendering. Product branding is fixed in the shared template.

Import only the focused React Email components and renderer used at runtime. Do
not depend on the preview/CLI package from production rendering code.

Tests must prove that each code template renders both formats, includes its
required code and support route, uses localized language
metadata and copy, handles singular expiry units, retains meaningful-text WCAG
AA contrast, and does not emit missing placeholder values. Delivery integration
tests remain responsible for proving that sensitive content stays out of
ordinary logs, Redis payloads, and external telemetry
(`docs/design-docs/observability.md`).

### Shared footer and warning

Code emails carry one warning line, “Do not share this code with anyone.”, and
every email (codes and invitations) uses the shared footer from the workspace
email standard (`templates/email.md`): who it was sent to and why, a
purpose-specific unexpected-message prompt, “Need help? Visit support.” with “Visit
support” as the link (the plain text writes the address after it), then the
sign-off: the `ntumie.` wordmark, the product's site (the origin of
`EMAIL_SUPPORT_URL`), then “© <year> Shikome Technology Limited, Dar es Salaam,
Tanzania.”, so every email shows where it came from. The copyright names the company, never the
product, and the slogan stays out of emails. Code emails say “Didn't request
this? You can safely ignore this email.” Invitations say “Not expecting this
invitation? You can ignore it; nothing changes.” The invitation's hand-written
plain text says the same, in the same words and order.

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
The header wordmark is 22 px, weight 700, alone; the footer's wordmark is 15 px
over the 13 px copyright line. These are inline email styles shared by codes
and service invitations. Web footers use the separate About/navigation contract in the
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
delivery beyond the provider's deduplication window; resolve uncertain outcomes
explicitly before resending expired authentication material.

The queue adapter owns bounded connection/retry/shutdown behavior. Versioned
jobs carry only opaque delivery references and approved correlation context.
Malformed known jobs fail terminally; unknown versions remain recoverable across
rolling upgrades. Prove duplicate delivery, Redis loss/recovery, worker death,
poison jobs, and retry exhaustion against isolated real services.

## Auth Integration Gate

Inject persistence, configuration, and durable-delivery callbacks into the
better-auth composition root. Prove callbacks persist intent before reporting
success; where better-auth and the outbox cannot share a transaction, document
and test the recovery path. Preserve `resolveSessionUser`, app-owned hub
onboarding, and the raw auth handler before body parsers.

Email signup and email proofs use codes only; other sign-in methods follow
[passwordless security](passwordless-security.md). The transaction-scoped integration proves one-time consumption,
resend invalidation, concurrent completion, cross-device sign-in and replay
rejection on the pinned dependency. GET never consumes an email proof. The
Google OAuth callback is the protocol-specific state/PKCE-validated exception. Six-digit
verification codes are keyed-hashed through the supported auth integration;
shared issue/verify budgets and non-enumerating issuance responses apply.
See the [integration contract](auth-delivery-integration.md) for endpoints,
transaction semantics, retention, failure recovery and local acceptance.

Account email is fixed (ADR-0041). The former two-inbox email-change API is
retired. Any future identity change needs a dedicated POST action with an agreed
proof and notification policy. Security audit outcomes never include codes or links.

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

- verify the Resend webhook signature against the raw request body (respect the
  better-auth-before-body-parser ordering in `app.setup.ts` — the webhook route
  needs the raw body, like the auth handler);
- reject invalid signatures;
- process webhook deliveries idempotently because providers retry;
- retain only fields required for delivery state and support;
- avoid logging webhook payloads;
- alert on sustained webhook failures.

Subscribe initially to `email.sent`, `email.delivered`, `email.delivery_delayed`,
`email.bounced`, `email.complained`, `email.failed`, and `email.suppressed`.

Disable open and click tracking unless there is a concrete product requirement.
They add privacy considerations and are not needed for authentication or
share-notification emails.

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

Store only the minimum delivery metadata. Delivery/webhook metadata retains
30 days; credential payloads are erased on terminal outcomes or expiry. The
[integration contract](auth-delivery-integration.md) owns retention details.

Credential-bearing render inputs need an explicit shorter lifecycle than
delivery metadata. Strip them on delivery or terminal failure; sweep abandoned
pending intents without disrupting live claims or legitimate retries. Do not
deliver already expired challenges. Test cleanup after relay exhaustion as well
as after worker attempts: a message the worker never sees can otherwise retain
a plaintext code indefinitely. Hashing the auth verification row alone does
not protect a renderable copy in the outbox. Review any transient plaintext
retention and access boundary before enabling code delivery.

## Secrets

Store `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_SUPPRESSION_SECRET`, and sending-domain
configuration. Provide credentials to the API or email worker through the
deployment's restricted `_FILE` secret contract
(`docs/design-docs/infra-deployment.md`). Do not bake them into images, source
control, or external telemetry.

`EMAIL_SUPPRESSION_SECRET` is a stable, independent HMAC key of at least 32
characters, required in production. Preserve it across auth-secret rotation
and database restore; changing it requires an explicit suppression rekey/import.
Credential expiry erases render inputs but retains the outbox delivery reference
for signed provider-event correlation during the 30-day metadata lifecycle.
See [auth delivery](auth-delivery-integration.md) for the implemented contract.

## Alternatives

Re-evaluate the provider when delivery volume or pricing materially changes,
regional data-handling requirements change, support or deliverability does not
meet requirements, or the product needs advanced inbound mail, marketing
automation, or dedicated IP controls. Likely alternatives are Postmark for a
strongly transactional focus and Amazon SES when cost optimization justifies the
additional operational overhead.
