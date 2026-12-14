# Collection discussion

Status: implemented. Comments, replies, answers, one pinned question and
moderation on a collection; access is the collection's own policy.

## Model and access

`collection_comments` hangs off one collection (cascade on delete): `parent_id`
for one level of replies, `state` visible/hidden/deleted, at most one `accepted`
reply per question (partial unique index), `pinned_at` on at most one question
per collection (partial unique index `collection_comments_one_pin`, and a CHECK
that only a visible top-level question is pinned), `author_user_id` set null if
the account goes. Every collection takes comments; there is no switch
([ADR-0077](../engineering-decisions/0077-collections-stay-in-their-hub-and-comments-are-always-on.md)), and a read-only private collection
(ADR-0078) still takes them. Access is
the collection policy, unchanged: reading the discussion requires `canRead`;
posting additionally requires a session, access that didn't come only from a link
key (a link reader who wasn't added gets `comment_needs_access`, and the list
returns `canComment: false`) and no active hold; hiding requires `keeps` (owner or direct contributor, read-only or not);
marking a reply as the answer is open to the question's author or a moderator
(`keeps`), and marking another replaces it; pinning requires the
collection's owner and no hold, and pinning another question
replaces the pin (the pin lives on the comment, so it never changes the
collection's `updated_at`); edit/delete require authorship. Replies from the owner or a
contributor carry the role in the API (`author.role`: `owner` | `contributor`) and are
badged **Contributor** in the web — one label for everyone who maintains the
collection ([roles and labels](tenancy-and-access.md#roles-and-labels)). Hide is moderation of
others' comments (spam, abuse, off-topic) — contributors can't delete someone
else's words; on their own comments they see Delete instead. Routes:
`GET|POST /api/v1/collections/:id/comments` (link key accepted, cursor over
questions newest first, the pinned question first on the first page) and `PATCH|DELETE /api/v1/comments/:id`,
`POST /api/v1/comments/:id/{hide,show,accept,unaccept,pin,unpin}`.

Authors appear by username. An author's name links to their hub whenever that hub
is public (it has a public collection). The collection's owner carries
`author.role: owner`.

## Writing signed out

Anyone who can read a collection, except a link reader who wasn't added, sees its
comment box. Signed out, Post opens
"Sign in to post your comment" (a popover, so it needs no script). Its Sign in
submits the box to `/forms/comment-draft`, which keeps the comment and the
section or link it points to on the server for 15 minutes (the action-recovery
store; the browser holds only an HttpOnly `comment_draft` token,
`apps/web/src/lib/comment-draft.ts`) and goes to sign-in. Back on the
collection, the comment is in the box and the person posts it themselves;
nothing is posted for them. Posting clears the kept draft.

## Pagination

`GET /api/v1/collections/:id/comments` paginates questions with `cursor` and
`limit`. Each question includes `repliesNextCursor`; continue one question's
replies by supplying `replyTo=<question id>` and `replyCursor=<cursor>` alongside
the same question-page cursor. Reply cursors are bound to the question and
access is rechecked on every read. Each thread returns at most 100 readable
replies, with its readable accepted answer pinned first; other replies continue
in creation order. The native reader's More replies link preserves the question
page and link key, and works without JavaScript.

The API loads accepted answers for the question page together, then ranks
ordinary readable replies per question in one SQL query. A continuation filters
only its selected question; every other thread retains its first page. These
two reply queries do not grow with the number of questions. Mutation responses
reuse the authorized collection and database-returned comment within the existing
authority transaction; creating a comment also reuses its hold check.
