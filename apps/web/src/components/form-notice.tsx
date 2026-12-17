import { handleChangeDays, hubDeletionDays } from "@ntumie/types";
import { Toast } from "./toast";

const messages: Record<string, string> = {
  "save-removed": "Removed from Saved",
  "soon-search": "Search is on the way. Thanks for trying it; it helps us decide what comes next.",
  "soon-subscriptions":
    "Subscriptions are on the way. Thanks for trying; it helps us decide what comes next.",
  "soon-communities": "Noted. We'll tell you when communities open.",
  "soon-private_collections": "Plans are coming. We noted that you asked.",
  "soon-hub_picture": "Uploading a picture is coming. We noted that you asked.",
  "soon-person_picture": "Choosing another picture is coming. We noted that you asked.",
  "soon-data_download": "Download your data is coming. We noted that you asked.",
  "name-changed": "Full name changed. We've emailed you to say so.",
  "email-changed": "Email changed. We've told your old address too.",
  "password-changed": "Password changed. We've emailed you to say so.",
  "password-set": "Password set. We've emailed you to say so.",
  "passkey-added": "Passkey added",
  "passkey-removed": "Passkey removed",
  "authenticator-on": "Authenticator app on. Ntumie asks for its code after your password.",
  "authenticator-replaced": "Authenticator replaced. The old one no longer works.",
  "authenticator-off": "Authenticator off",
  "import-saved": "Ready links saved. Review any links still waiting below.",
  "import-queued": "Import queued. You can review another collection while it finishes.",
  "import-invalid":
    "Check the file format and limits. For CSV, use the template’s four columns and keep collections and sections together.",
  "import-large": "This file is too large. Use a file up to 10 MB.",
  "import-limited":
    "Finish one of your three open drafts, or wait for your daily lookup allowance to renew.",
  "collection-started": "Collection started. Name it, and say what it's for.",
  "collection-deleted": "Collection deleted.",
  "hub-limit": "You've started today's hubs. Try again tomorrow.",
  "link-not-public":
    "Use a public web address. Local, private and example addresses can't be opened by the people you share with.",
  "link-invalid":
    "Check the link: it must be a full http:// or https:// address without a username or password.",
  "choose-destination": "Choose where to save your link, or create a collection.",
  "name-section": "Name the new section.",
  "section-missing":
    "That section is no longer in the collection. Your link is still here: choose another section.",
  "save-failed": "We couldn't confirm the save. Your link is still here. Try saving it again.",
  "profile-saved": "Your profile has been saved.",
  "profile-invalid": "Check your profile fields, then try again.",
  "username-unavailable": "That username is already in use. Choose another.",
  "username-invalid": "Choose a different username using lowercase letters, numbers and hyphens.",
  "handle-cooldown": `You can change your hub's handle once every ${handleChangeDays} days.`,
  "handle-changed": "Handle changed.",
  "hub-saved": "Saved.",
  "picture-shuffled": "New picture",
  "hub-invalid": "Enter a name for your hub, up to 60 characters, and a description of up to 500.",
  "handle-unavailable": "That hub handle is already in use. Choose another.",
  "handle-invalid": "Choose a different hub handle using lowercase letters, numbers and hyphens.",
  invalid: "Check your details. The link may be incorrect or expired.",
  limited: "Too many attempts. Wait before trying again.",
  unavailable:
    "We couldn't confirm the result. Reload to check the current state before trying again.",
  "signout-failed": "We couldn't confirm sign-out. Try again.",
  done: "The action is complete.",
  "access-invited": "Invitation sent.",
  "access-changed": "Access changed.",
  "access-removed": "Removed. They can no longer open it.",
  "access-failed": "That didn't work. Check the details and try again.",
  "link-reset": "New link made. The old link no longer works.",
  "collection-read-only":
    "This private collection is read-only on the free plan. Make it public or link-only to change it, or upgrade.",
  "invitation-limit": "You've sent today's invitations. Try again tomorrow.",
  "collection-held": "Sharing is on hold. Contact support for review.",
  "version-conflict": "This collection changed since you opened it. Reload and try again.",
  "invite-accepted": "You can open it now. It's under Shared with me.",
  "hub-invited": "Invitation sent.",
  "hub-resent": "Sent again. The invitation lasts 30 days from now.",
  "hub-revoked": "Invitation revoked. The link in their email no longer works.",
  "hub-role-changed": "Role changed.",
  "hub-removed": "Removed. What they added stays.",
  "hub-left": "You left the hub.",
  "hub-joined": "You're in. This is the hub's home now.",
  "team-joined": "You're on the Ntumie team.",
  "team-invited": "Invitation sent. It lasts 7 days.",
  "team-resent": "Sent again. The invitation lasts 7 days from now.",
  "team-revoked": "Invitation revoked. The link in their email no longer works.",
  "team-role-changed": "Role changed.",
  "team-removed": "Removed from the team. They keep their account.",
  "hold-placed": "Held. It's out of sight until released.",
  "hold-released": "Released. It's public again.",
  "hub-held": "Held. The hub is out of sight until released.",
  "hub-released": "Released. The hub is back as it was.",
  "hub-handed": "Handed over. The hub has its new owner.",
  "hub-closed": "Closed. The hub is deleted in 30 days unless it's reopened.",
  "hub-reopened": "Reopened. The hub stays held until it's released.",
  "reports-dismissed": "Dismissed. Nothing changes for it.",
  "reports-passed-manager": "Passed to a manager. It stays in Reports, marked With a manager.",
  "reports-passed-admin": "Passed to an admin. It stays in Reports, marked With an admin.",
  "comment-hidden-team": "Hidden. Readers no longer see the comment; its hub's people still do.",
  "account-signed-out": "Signed out of Ntumie. They can sign in again at once.",
  "account-suspended": "Suspended. They're signed out and can't use Ntumie.",
  "account-unsuspended": "Suspension lifted. They can use Ntumie again.",
  "account-deactivated": "Deactivated. They're signed out and can't sign in.",
  "account-reactivated": "Reactivated. Their deletion is cancelled.",
  "deletion-cancelled": "Deletion cancelled. Everything is back as it was.",
  "hub-hidden": "Hidden. Only its people can open it and its collections.",
  "hub-shown": "Visible again.",
  "hub-deleted": `Deleted. It goes after ${hubDeletionDays} days; until then you can restore it.`,
  "hub-restored": "Restored. It's back as it was.",
  "hub-handle-mismatch": "Type the hub's handle exactly to delete it.",
  "hub-and-collection-deleted": `The hub and its last collection are deleted. They go after ${hubDeletionDays} days; until then you can restore them.`,
  "transfer-sent": "Transfer sent. They become the owner when they accept.",
  "transfer-cancelled": "Transfer cancelled.",
  "transfer-unavailable": "Only a manager of at least 7 days can be given the hub.",
  "transfer-accepted": "You own this hub now. Its old owner stays on as a manager.",
  "already-in-hub": "They're already in this hub.",
  "already-invited": "That address already has an invitation waiting.",
  "invite-unavailable":
    "This collection isn't taking new people right now. Ask the person who invited you.",
  "invite-invalid":
    "That invitation link doesn't work. Sign in with the address it was sent to, or ask for a new one.",
  "invite-retry":
    "We couldn't check your invitation just now. It's kept here: try again in a moment.",
  conflict: "This changed since you opened it. Review the latest state before submitting again.",
  forbidden: "This action isn't available for this account or collection.",
  signin: "Your session ended. Continue with email to return.",
  "signed-out": "You're signed out.",
  cleared: "Notifications cleared.",
  "comment-posted": "Comment posted.",
  "comment-saved": "Comment updated.",
  "comment-deleted": "Comment deleted.",
  "export-failed": "We couldn't make that file. Try again in a moment.",
  "comment-answer": "Marked as the answer.",
  "comment-pinned": "Pinned to the top.",
  "comment-hidden": "Hidden from readers",
  "comment-shown": "Shown to readers",
  "comment-empty": "Write something before posting (up to 2,000 characters).",
  "comment-unavailable": "We couldn't update that comment. Reload the page and try again.",
};
// Transient confirmations become a top toast; anything the reader must act on
// stays inline beside the form, in an info, warning or error tone.
const toasts = new Set([
  "save-removed",
  "soon-search",
  "soon-subscriptions",
  "soon-communities",
  "soon-private_collections",
  "soon-hub_picture",
  "soon-person_picture",
  "soon-data_download",
  "name-changed",
  "email-changed",
  "password-changed",
  "password-set",
  "passkey-added",
  "passkey-removed",
  "authenticator-on",
  "authenticator-replaced",
  "authenticator-off",
  "handle-changed",
  "hub-saved",
  "picture-shuffled",
  "collection-started",
  "collection-deleted",
  "hub-shown",
  "hub-restored",
  "transfer-cancelled",
  "profile-saved",
  "done",
  "sent",
  "resent",
  "signed-out",
  "cleared",
  "comment-posted",
  "comment-saved",
  "comment-deleted",
  "comment-answer",
  "comment-pinned",
  "comment-hidden",
  "comment-shown",
]);
const info = new Set(["invitation-accepted", "signin"]);
const errors = new Set([
  "link-invalid",
  "name-section",
  "link-not-public",
  "save-failed",
  "export-failed",
  "hub-limit",
  "profile-invalid",
  "handle-unavailable",
  "handle-invalid",
  "handle-cooldown",
  "hub-invalid",
  "hub-handle-mismatch",
  "transfer-unavailable",
  "invite-retry",
  "invalid",
  "unavailable",
  "signout-failed",
  "forbidden",
  "comment-empty",
  "comment-unavailable",
]);
export function FormNotice({ code, wait }: { code?: string; wait?: string }) {
  const message = code ? messages[code] : undefined;
  if (!code || !message) return null;
  const seconds = Math.min(600, Math.max(0, Number(wait) || 0));
  const text = `${message}${seconds > 0 ? ` Wait at least ${seconds} seconds.` : ""}`;
  if (toasts.has(code))
    return (
      <Toast
        key={`${code}:${text}`}
        message={text}
        tone={code === "sent" || code === "resent" || code.startsWith("soon-") ? "info" : "success"}
      />
    );
  const tone = info.has(code) ? " info" : errors.has(code) ? " error" : "";
  return (
    <div className={`form-notice${tone}`} role="status">
      <p>{text}</p>
    </div>
  );
}
