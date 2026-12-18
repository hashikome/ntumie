# Free public curation and paid convenience

Status: accepted product direction in
[ADR-0028](../engineering-decisions/0028-free-public-curation-paid-private-sharing.md);
private collections are premium under
[ADR-0078](../engineering-decisions/0078-private-collections-are-premium.md).
Public creation defaults, the three read settings, the account plan
(`users.plan`) and the Upgrade fake door are implemented; billing is not, and no
plans are sold yet (premium is set in the database).

## Free and paid boundaries

| Capability | Intended model |
| --- | --- |
| Public and link-only collections | Free and unlimited, with contributor invitations; Public by default for new collections |
| Private collections (Only people with access) | Premium, by the owner, with no people limit for now; invitees need no paid plan. Until plans are sold, choosing Private on the free plan is the **Upgrade** fake door |
| Bookmarks and CSV import | Free, through reviewed imports; operational file/job limits still apply |
| Richer Gravatar profile display | Planned paid information beyond avatars; fields, consent and entitlements still to be specified |
| AI curator | Paid proposals for collections, sections, tags and context, reviewed before import |
| Link-health monitoring | Paid checks, unavailable/recovery updates and redirects for owner approval; no automatic URL replacement |
| DOCX import | Paid document extraction into a reviewed draft, including Google Docs exported as DOCX |

The goal is to make creating and sharing useful guides easy. Free ordinary imports
help people bring existing libraries over. AI organization and DOCX extraction
charge for additional convenience. Restricting who can read is the paid line;
being unlisted costs nothing to offer and stays free.

The owner pays. A participant's paid plan cannot substitute for the owner's
entitlement. Invitations to public and link-only collections stay free. Payment changes neither the roles
nor the policy boundary: contributors work inside invited collections, never the
hub, and cannot import or perform owner operations.

DOCX extraction and AI organization are independent paid capabilities. Deterministic
DOCX parsing remains paid, while deterministic bookmarks/CSV import stays free.
Applying AI to a free input is still a paid operation. Direct Google account access,
PDF import and other document formats are separate scope decisions.

Paid [link-health monitoring](link-health.md) adds ongoing maintenance: notify the
owner of unavailable or recovered links and propose redirect updates for approval.
It never silently rewrites saved URLs. Ordinary metadata fetching remains free.

## Creation and visibility

New collections default to Public, with Anyone with the link and Only people with
access as visible choices, consistently for Save a link, Start a collection and new
import destinations; the last explicit choice is remembered for the next new
collection, except that a remembered Private falls back to Public on the free plan.
On the free plan Only people with access carries a Premium tag. The selected setting shows before the person saves or commits. Import
drafts and uploaded files are private working data, not collections. Existing
destinations keep their setting when items are added. Nothing ever makes a private
collection public on its own.

## The plan and the Upgrade fake door

The plan check is the API's, in the policy service (`apps/api/src/modules/hubs/plan.ts`).
A free account choosing Private, through Manage access, Save a link, Start a collection
or an import draft, is refused with `premium_required`; the web records
`private_collections` interest (`POST /api/v1/interest`,
[ADR-0070](../engineering-decisions/0070-product-analytics-and-fake-doors.md)), says
"Plans are coming. We noted that you asked." and leaves the setting as it was.

A free account's existing private collection stays private and is read-only
(`collection_read_only`): its people keep reading and commenting, nobody edits its
content or adds people, and accepting an open invitation is refused while the
invitation is kept. The owner may delete it, remove people, change roles, or make it
public or link-only, which unlocks it (going back to private is premium again); its
keepers keep Export and comment moderation. The reader shows the owner "This private
collection is read-only on the free plan. Make it public or link-only to change it, or
upgrade." with Upgrade, and Manage access shows that line instead of the invite field.
The Ntumie team never changes a collection's read setting: its lever is a hold
([service operations](service-operations.md#holds)), which works whatever the plan.

When billing exists, grant suspension, grace periods and what happens to existing
people on downgrade must be settled first. Preserve owner reading, export and
deletion; never erase collections or silently widen access. Unlimited collections
don't remove abuse prevention, request budgets, file-size limits or worker bounds.

## Commercial details still open

Set paid tiers and any limits per tier, prices, billing cadence, extra capacity, and AI/DOCX
usage budgets, plus monitoring cadence and link-health allowances. Compare recurring private collaboration with credits or one-off
processing purchases. Define successful/partial/failed/cancelled-job charging and
idempotent usage before taking payment. Provider choice and data retention remain
implementation decisions; no revenue forecast or willingness-to-pay result is implied.

“Curator account” remains a working name, not a requirement that only professional
curators may buy these services. Analytics, API credentials and richer
hub presentation remain additional candidates. Aggregate analytics must not track
individual readers; API credentials use normal authorization and budgets. Selling
reader access to a curator's content is separate and uncommitted.

## Delivery references

[ADR-0028](../engineering-decisions/0028-free-public-curation-paid-private-sharing.md)
records this packaging and the constraints that bind it. See the [backlog](../backlog/curation-and-paid-services.md),
[delivery plan](../exec-plans/active/evaluate-curation-and-paid-services.md),
[bulk import](bulk-import.md) and [assisted curation](ai-curation.md).

## Public writing boundary

Keep commercial strategy, plan boundaries and pricing mechanics in this product
repository. The notebook origin story and portfolio project page describe Paul's
motivation, capabilities and future possibilities without disclosing paywalls or
commercial rules. Publishing those details requires a separate explicit decision.
