import type { IsoTimestamp, PersonRef } from "./envelope.js";

// Who wrote a comment: the person reference, their role in the collection's hub or as its contributor,
// and the oldest hub they own (their name links to it; someone who owns none shows as plain text).
export interface CommentAuthor extends PersonRef {
  /** How Ntumie shows the person (their display name), beside the username. */
  name: string;
  role: import("./operations.js").HubRole | "contributor" | null;
  hubId: string | null;
  /** They left Ntumie or were deactivated: their name stays, marked, until their data is deleted. */
  deactivated: boolean;
}

/** A section or item a comment is about; title null when it has none yet. */
export interface CommentScopeRef {
  id: string;
  title: string | null;
}

export interface CommentView {
  id: string;
  parentId: string | null;
  /** Section the question is about; replies inherit their parent's. */
  section: CommentScopeRef | null;
  /** Item attached from its Discuss action; replies inherit their parent's. */
  item: CommentScopeRef | null;
  // Null for hidden (to non-moderators) or deleted comments kept for their replies.
  body: string | null;
  state: "visible" | "hidden" | "deleted";
  /** Hidden by the Ntumie team (shown to the collection's moderators): it can't be shown again. */
  hiddenByTeam: boolean;
  // A reply marked as the answer to its question (by the question's author, the owner or a
  // contributor).
  accepted: boolean;
  /** A question the collection's owner pinned to the top; it comes first. */
  pinned: boolean;
  author: CommentAuthor | null;
  version: number;
  createdAt: IsoTimestamp;
  editedAt: IsoTimestamp | null;
  canEdit: boolean;
  canModerate: boolean;
  /** When the viewer reported it, while their report is open (Report then says so). */
  reportedAt: IsoTimestamp | null;
  /** On a question: the viewer may mark one of its replies as the answer. */
  canMarkAnswer: boolean;
  replies: CommentView[];
  // Continue this thread with replyTo=id and replyCursor on the same question page.
  repliesNextCursor: string | null;
}

export interface CommentThreads {
  comments: CommentView[];
  // The viewer may post (signed in, has access, not on hold).
  canComment: boolean;
  /** The collection's owner pins one question to the top. */
  canPin: boolean;
  /** The threads the viewer can see (Discussion's All); replies are counted on their thread. */
  total: number;
  /** Questions with an answer the viewer can see (the Answered filter). */
  answered: number;
}

export interface CreateCommentRequest {
  body: string;
  parentId?: string;
  /** Top-level only: a section heading in this collection. */
  sectionId?: string;
  /** Top-level only: a link item in this collection. */
  itemId?: string;
}

/** Longest comment body accepted for new and edited comments. */
export const maxCommentLength = 2000;

export interface UpdateCommentRequest {
  body: string;
  version: number;
}
