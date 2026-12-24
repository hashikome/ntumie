import {
  type CommentScopeRef,
  type CommentThreads,
  type CommentView,
  maxCommentLength,
} from "@ntumie/types";
import type { ReactNode } from "react";
import { hubRoleLabel } from "../lib/hub-roles";
import { AppForm } from "./app-form";
import { Avatar } from "./avatar";
import { CommentFocus } from "./comment-focus";
import { type ComposerRef, DiscussionComposer } from "./discussion-composer";
import { FormNotice } from "./form-notice";
import { Icon } from "./icon";
import { ShortTime } from "./local-time";
import { PopupClose } from "./popup-close";
import { ReportPopup } from "./report-popup";
import { SheetHead } from "./sheet-head";
import { ThreadMore } from "./thread-more";

// The discussion beside a collection (prototype discussion, threadHtml, msgHtml). Every action is a
// native form posting to /forms/comment-*, so it works without JavaScript; the API decides every
// permission, and the forms return here with a notice and an anchor.
function ActionForm({
  action,
  id,
  returnTo,
  children,
  className,
}: {
  action: string;
  id: string;
  returnTo: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <AppForm action={`/forms/${action}`} method="post" className={className}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {children}
    </AppForm>
  );
}

type Context = {
  collectionId: string;
  returnTo: string;
  canComment: boolean;
  canPin: boolean;
  /** Readers may report others' comments (the collection is readable by anyone). */
  reportable: boolean;
  linkOnly: boolean;
  signedIn: boolean;
  editing?: string;
  /** The question whose replies are being paged through (`?rt=`); they stay open. */
  replyTo?: string;
};

const withParams = (base: string, params: Record<string, string>) =>
  `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;

// A section or link a question points to: an anchor to it in the document.
function Ref({ kind, scope }: { kind: "section" | "item"; scope: CommentScopeRef }) {
  return (
    <a className="ref" href={`#${kind}-${scope.id}`}>
      <Icon name={kind === "section" ? "hash" : "link"} />
      <span>{scope.title ?? (kind === "section" ? "A section" : "A link")}</span>
    </a>
  );
}

// A comment's actions behind its ⋮ (a popover, so it opens without a script): Pin for the owner's
// questions; Edit and Delete for its author; Hide or Show for those who keep the collection (never
// Show for one the Ntumie team hid); Report for everyone else.
function CommentMenu({
  comment,
  question,
  ctx,
}: {
  comment: CommentView;
  question: boolean;
  ctx: Context;
}) {
  if (comment.state === "deleted") return null;
  const pin = question && ctx.canPin && comment.state === "visible";
  const moderate = comment.canModerate && !comment.canEdit && !comment.hiddenByTeam;
  const report =
    ctx.reportable && !comment.canEdit && !comment.canModerate && comment.state === "visible";
  if (!pin && !comment.canEdit && !moderate && !report) return null;
  const menu = `comment-menu-${comment.id}`;
  const confirm = `comment-delete-${comment.id}`;
  // The prototype names the author by their first name here.
  const name = comment.author?.name.split(" ")[0] || comment.author?.username || "this person";
  return (
    <>
      <button
        className="btn quiet icon msg-more"
        type="button"
        popoverTarget={menu}
        aria-label={`Actions for ${name}'s comment`}
        title="More"
      >
        <Icon name="more" />
      </button>
      <div id={menu} className="pop card row-menu comment-menu menu-sheet" popover="auto">
        <SheetHead title="Comment" popover={menu} />
        {pin && (
          <ActionForm
            action={comment.pinned ? "comment-unpin" : "comment-pin"}
            id={comment.id}
            returnTo={ctx.returnTo}
          >
            <button type="submit" className="menu-item">
              <Icon name="pin" />
              {comment.pinned ? "Unpin" : "Pin"}
            </button>
          </ActionForm>
        )}
        {comment.canEdit && (
          <a
            className="menu-item"
            href={`${withParams(ctx.returnTo, { edit: comment.id })}#comment-${comment.id}`}
          >
            <Icon name="pencil" />
            Edit
          </a>
        )}
        {comment.canEdit && (
          <button className="menu-item" type="button" popoverTarget={confirm}>
            <Icon name="trash" />
            Delete
          </button>
        )}
        {moderate && (
          <ActionForm
            action={comment.state === "hidden" ? "comment-show" : "comment-hide"}
            id={comment.id}
            returnTo={ctx.returnTo}
          >
            <button type="submit" className="menu-item">
              <Icon name="eye" />
              {comment.state === "hidden" ? "Show to readers" : "Hide from readers"}
            </button>
          </ActionForm>
        )}
        {report && (
          <ReportPopup
            kind="comment"
            targetId={comment.id}
            returnTo={`${ctx.returnTo}#comment-${comment.id}`}
            signedIn={ctx.signedIn}
            openerClass="menu-item"
            reportedAt={comment.reportedAt}
            opener={
              <>
                <Icon name="flag" />
                Report
              </>
            }
          />
        )}
      </div>
      {comment.canEdit && (
        <div
          id={confirm}
          className="confirm-pop card"
          popover="auto"
          role="alertdialog"
          aria-labelledby={`${confirm}-h`}
        >
          <PopupClose popover={confirm} />
          <h3 id={`${confirm}-h`}>Delete this comment?</h3>
          <p>It's removed for everyone. Replies stay, under “This comment was deleted.”</p>
          <ActionForm action="comment-delete" id={comment.id} returnTo={ctx.returnTo}>
            <div className="confirm-acts">
              <button
                className="btn quiet"
                type="button"
                popoverTarget={confirm}
                popoverTargetAction="hide"
              >
                Cancel
              </button>
              <button className="btn danger" type="submit">
                Delete
              </button>
            </div>
          </ActionForm>
        </div>
      )}
    </>
  );
}

function Message({
  comment,
  question,
  ctx,
}: {
  comment: CommentView;
  question: boolean;
  ctx: Context;
}) {
  const author = comment.author;
  const role =
    author?.role === "contributor"
      ? "Contributor"
      : author?.role
        ? hubRoleLabel[author.role]
        : null;
  const head = (
    <div className="who">
      {author && <Avatar userId={author.userId} />}
      {author ? (
        author.hubId ? (
          <a className="who-name" href={`/h/${author.hubId}`} title={author.name}>
            {author.username}
          </a>
        ) : (
          <b title={author.name}>{author.username}</b>
        )
      ) : (
        <b>Former member</b>
      )}
      {author?.deactivated && <span className="who-gone">Deactivated</span>}
      {role && <span className="who-role">{role}</span>}
      <span className="who-time">
        <ShortTime at={comment.createdAt} />
        {comment.editedAt && comment.state !== "deleted" && " · edited"}
      </span>
      <CommentMenu comment={comment} question={question} ctx={ctx} />
    </div>
  );
  const refs =
    question && (comment.section || comment.item) ? (
      <div className="refs">
        {comment.section && <Ref kind="section" scope={comment.section} />}
        {comment.item && <Ref kind="item" scope={comment.item} />}
      </div>
    ) : null;
  if (comment.state === "deleted" || comment.body === null)
    return (
      <div className="msg gone">
        {head}
        {refs}
        <p className="msg-gone">
          {comment.state === "deleted"
            ? "This comment was deleted."
            : "Hidden by those who keep this collection."}
        </p>
      </div>
    );
  if (ctx.editing === comment.id && comment.canEdit)
    return (
      <div className="msg">
        {head}
        <ActionForm
          action="comment-edit"
          id={comment.id}
          returnTo={ctx.returnTo}
          className="reply msg-edit"
        >
          <input type="hidden" name="version" value={comment.version} />
          <label htmlFor={`comment-edit-${comment.id}`} className="sr-only">
            Edit your comment
          </label>
          <textarea
            id={`comment-edit-${comment.id}`}
            name="body"
            required
            maxLength={maxCommentLength}
            rows={3}
            defaultValue={comment.body}
          />
          <div className="acts">
            <a className="btn sm quiet" href={`${ctx.returnTo}#comment-${comment.id}`}>
              Cancel
            </a>
            <button type="submit" className="btn sm primary">
              Save
            </button>
          </div>
        </ActionForm>
      </div>
    );
  return (
    <div className="msg">
      {head}
      {refs}
      <p className="msg-body">{comment.body}</p>
      {comment.state === "hidden" && (
        <p className="msg-note">
          {comment.hiddenByTeam
            ? "Hidden from readers by the Ntumie team. Only contributors see it."
            : "Hidden from readers. Only contributors see it."}
        </p>
      )}
    </div>
  );
}

// "Mark as the answer" under a reply, for the question's author and those who keep the collection.
function MarkAnswer({
  reply,
  question,
  ctx,
}: {
  reply: CommentView;
  question: CommentView;
  ctx: Context;
}) {
  if (!question.canMarkAnswer || reply.state !== "visible") return null;
  return (
    <ActionForm
      action={reply.accepted ? "comment-unaccept" : "comment-accept"}
      id={reply.id}
      returnTo={ctx.returnTo}
      className="mark-form"
    >
      <button type="submit" className="linkish">
        {reply.accepted ? "Unmark" : "Mark as the answer"}
      </button>
    </ActionForm>
  );
}

function Thread({
  question,
  ctx,
  ownerName,
  commentCursor,
}: {
  question: CommentView;
  ctx: Context;
  ownerName?: string;
  commentCursor?: string;
}) {
  const answer = question.replies.find((reply) => reply.accepted);
  const rest = question.replies.filter((reply) => reply !== answer);
  const name = question.author?.username ?? "this comment";
  const replying = ctx.canComment && question.state !== "deleted";
  return (
    <li className={`thread${question.pinned ? " pinned" : ""}`} id={`comment-${question.id}`}>
      {question.pinned && (
        <p className="pin-tag">
          <Icon name="pin" />
          Pinned by {ownerName ?? "the owner"}
        </p>
      )}
      <Message comment={question} question ctx={ctx} />
      {answer && (
        <div className="reply-msg is-ans" id={`comment-${answer.id}`}>
          <Message comment={answer} question={false} ctx={ctx} />
          <p className="answer-tag">
            <Icon name="check" />
            Marked as the answer
            {question.canMarkAnswer && (
              <>
                {" · "}
                <MarkAnswer reply={answer} question={question} ctx={ctx} />
              </>
            )}
          </p>
        </div>
      )}
      <ThreadMore
        count={rest.length}
        more={Boolean(answer)}
        replyIds={rest.map((reply) => reply.id)}
        open={ctx.replyTo === question.id || rest.some((reply) => reply.id === ctx.editing)}
        replies={
          <div className="replies">
            {rest.map((reply) => (
              <div className="reply-msg" id={`comment-${reply.id}`} key={reply.id}>
                <Message comment={reply} question={false} ctx={ctx} />
                <MarkAnswer reply={reply} question={question} ctx={ctx} />
              </div>
            ))}
            {question.repliesNextCursor && (
              <a
                className="linkish"
                href={`${withParams(ctx.returnTo, {
                  ...(commentCursor ? { cc: commentCursor } : {}),
                  rt: question.id,
                  rc: question.repliesNextCursor,
                })}#comment-${question.id}`}
              >
                More replies
              </a>
            )}
          </div>
        }
        signInHref={
          !ctx.signedIn && !ctx.linkOnly && question.state !== "deleted"
            ? `/sign-in?${new URLSearchParams({
                returnTo: `${withParams(ctx.returnTo, { compose: "comment" })}#comment-composer`,
              })}`
            : undefined
        }
        replyForm={
          replying ? (
            <ActionForm
              action="comment-post"
              id={ctx.collectionId}
              returnTo={ctx.returnTo}
              className="reply"
            >
              <input type="hidden" name="parentId" value={question.id} />
              <label htmlFor={`reply-${question.id}`} className="sr-only">
                Reply to {name}
              </label>
              <textarea
                id={`reply-${question.id}`}
                name="body"
                required
                maxLength={maxCommentLength}
                rows={2}
                placeholder={`Reply to ${name}`}
              />
              <div className="acts">
                <button type="button" className="btn sm" data-reply-cancel>
                  Cancel
                </button>
                <button type="submit" className="btn sm primary">
                  Reply
                </button>
              </div>
            </ActionForm>
          ) : null
        }
      />
    </li>
  );
}

export function Comments({
  collectionId,
  threads,
  returnTo,
  signedIn,
  notice,
  olderHref,
  commentCursor,
  composerOpen = false,
  refs = [],
  answeredOnly = false,
  editing,
  replyTo,
  ownerName,
  reportable = false,
  linkOnly = false,
  draft,
}: {
  collectionId: string;
  threads: CommentThreads | null;
  returnTo: string;
  signedIn: boolean;
  notice?: string;
  olderHref?: string;
  commentCursor?: string;
  /** Opened from a sign-in return or "Ask": the composer takes focus. */
  composerOpen?: boolean;
  /** The collection's sections and links, for "#" in the composer. */
  refs?: ComposerRef[];
  answeredOnly?: boolean;
  /** The comment being edited (`?edit=`). */
  editing?: string;
  /** The question whose replies are being paged through. */
  replyTo?: string;
  /** Who pins: the collection's owner, named on the pinned question. */
  ownerName?: string;
  reportable?: boolean;
  /** Read through its link: only the people added to it comment. */
  linkOnly?: boolean;
  /** A comment written signed out, back in the box after signing in. */
  draft?: { body: string; refs: string[] };
}) {
  const ctx: Context = {
    collectionId,
    // Actions and "More replies" stay in the Answered filter when it's on.
    returnTo: answeredOnly ? withParams(returnTo, { answered: "1" }) : returnTo,
    canComment: Boolean(threads?.canComment),
    canPin: Boolean(threads?.canPin),
    reportable,
    linkOnly,
    signedIn,
    editing,
    replyTo,
  };
  return (
    <section className="comments" id="comments" aria-labelledby="comments-title">
      <CommentFocus open={composerOpen} />
      <div className="disc-top">
        <div className="pane-head">
          <h2 id="comments-title">Discussion</h2>
          {threads && (
            <nav className="seg comment-filter" aria-label="Show">
              <a href={`${returnTo}#comments`} aria-current={answeredOnly ? undefined : "true"}>
                All <span>{threads.total}</span>
              </a>
              <a
                href={`${withParams(returnTo, { answered: "1" })}#comments`}
                aria-current={answeredOnly ? "true" : undefined}
              >
                Answered <span>{threads.answered}</span>
              </a>
            </nav>
          )}
          <button
            className="btn quiet icon disc-close"
            type="button"
            popoverTarget="discussion"
            popoverTargetAction="hide"
            aria-label="Close the discussion"
          >
            <Icon name="x" />
          </button>
        </div>
        {notice && <FormNotice code={notice} />}
        {!threads ? (
          <p className="disc-note">The discussion couldn't load. Reload to try again.</p>
        ) : threads.canComment ? (
          // A new comment changes the total: the box starts empty, its chips cleared.
          <DiscussionComposer
            key={threads.total}
            collectionId={collectionId}
            returnTo={returnTo}
            refs={refs}
            draft={draft}
          />
        ) : linkOnly ? (
          <p className="disc-note">
            Only people added to this collection can comment. You can read it because you have its
            link.
          </p>
        ) : signedIn ? (
          <p className="disc-note">
            Only people added to this collection can comment, and not while it's under review.
          </p>
        ) : (
          // Signed out, anyone may write; Post asks them to sign in, keeping what they wrote.
          <DiscussionComposer collectionId={collectionId} returnTo={returnTo} refs={refs} visitor />
        )}
      </div>
      {/* The pane around it scrolls on desktop; on phones and tablets the sheet does. */}
      <div className="comments-body">
        {threads && threads.comments.length > 0 && (
          <ol className="threads">
            {threads.comments.map((question) => (
              <Thread
                key={question.id}
                question={question}
                ctx={ctx}
                ownerName={ownerName}
                commentCursor={commentCursor}
              />
            ))}
          </ol>
        )}
        {threads && threads.comments.length === 0 && (
          <p className="comments-empty">
            {answeredOnly
              ? "Nothing has an answer yet."
              : "No one has said anything yet. Ask a question or add what you know."}
          </p>
        )}
        {olderHref && (
          <a className="btn comments-older" href={olderHref}>
            Older comments
          </a>
        )}
      </div>
    </section>
  );
}
