import type { DependencyStatus } from "./status.js";

// Safe fallback text is part of the API protocol. Clients branch on codes and
// own presentation/localization; never parse server exception messages.
export const apiErrors = {
  capture_destination_required: { status: 409, message: "Choose a collection for this link" },
  capture_section_missing: {
    status: 409,
    message: "That section is no longer in the collection; choose another",
  },
  comment_needs_access: {
    status: 403,
    message: "Only people added to this collection can comment.",
  },
  support_limit: {
    status: 429,
    message: "Contact support has had a lot of messages today. Try again tomorrow.",
  },
  invitation_limit: {
    status: 429,
    message: "You've sent today's invitations. Try again tomorrow.",
  },
  hub_name_taken: { status: 409, message: "You already run a hub with that name" },
  already_in_hub: { status: 409, message: "They're already in this hub" },
  person_blocked: {
    status: 409,
    message: "They're blocked in this hub. Unblock them in Access first.",
  },
  already_on_team: { status: 409, message: "They're already on the team" },
  already_invited: { status: 409, message: "That address already has an invitation waiting" },
  hub_limit: { status: 429, message: "You've started today's hubs. Try again tomorrow." },
  subscribe_limit: {
    status: 429,
    message: "You've subscribed to a lot of hubs today. Try again tomorrow.",
  },
  hub_never_empty: {
    status: 409,
    message: "A hub can't be empty: its last collection goes only with the hub, by its owner",
  },
  hub_handle_mismatch: { status: 400, message: "Type the hub's handle exactly to delete it" },
  transfer_unavailable: {
    status: 409,
    message: "Only a manager of at least 7 days can be given the hub",
  },
  premium_required: {
    status: 403,
    message: "Only people with access is a premium feature.",
  },
  collection_read_only: {
    status: 403,
    message: "This private collection is read-only on the free plan.",
  },
  sign_in_not_recognised: {
    status: 401,
    message: "That email and password don't match. Try again, or reset your password.",
  },
  sign_in_wrong_code: { status: 401, message: "That code does not match" },
  sign_in_expired: { status: 410, message: "That code or link has expired" },
  sign_in_too_many: { status: 429, message: "Too many tries. Wait a moment and try again." },
  sign_in_weak_password: { status: 400, message: "Use at least 12 characters" },
  sign_in_name_required: { status: 400, message: "Enter your first and last name" },
  sign_in_flow_expired: { status: 410, message: "That took too long. Start again." },
  sign_in_too_many_passkeys: { status: 409, message: "You have the most passkeys allowed" },
  sign_in_suspended: { status: 403, message: "This account is suspended" },
  sign_in_deactivated: { status: 403, message: "This account is deactivated" },
  sign_in_deleted: { status: 403, message: "This account was deleted" },
  sign_in_needs_passkey: {
    status: 403,
    message: "Confirm it's you with your passkey to turn off the authenticator app",
  },
  sign_in_last_way_in: {
    status: 409,
    message: "That's your only way to sign in. Add another first.",
  },
  confirm_required: { status: 403, message: "Confirm it's you first" },
  sign_in_same_email: { status: 400, message: "That's the email you sign in with now" },
  hand_over_required: {
    status: 409,
    message: "Hand over or delete the hubs you own before you leave",
  },
  sign_in_unavailable: {
    status: 503,
    message: "Signing in isn't available right now. Try again in a few minutes.",
  },
  collection_held: { status: 403, message: "Collection distribution is restricted" },
  bad_request: { status: 400, message: "Invalid request" },
  link_not_public: {
    status: 400,
    message:
      "Use a public web address; local, private and example addresses can't be opened by others",
  },
  unauthorized: { status: 401, message: "Authentication required" },
  forbidden: { status: 403, message: "Forbidden" },
  not_found: { status: 404, message: "Not found" },
  /** An invitation's link that was used: it works once. */
  invitation_accepted: { status: 410, message: "This invitation has been accepted" },
  method_not_allowed: { status: 405, message: "Method not allowed" },
  request_timeout: { status: 408, message: "Request timed out" },
  conflict: { status: 409, message: "Request conflicts with current state" },
  payload_too_large: { status: 413, message: "Payload too large" },
  unsupported_media_type: { status: 415, message: "Unsupported media type" },
  too_many_requests: { status: 429, message: "Too many requests" },
  internal_error: { status: 500, message: "Internal server error" },
  service_unavailable: { status: 503, message: "Service temporarily unavailable" },
  dependencies_unavailable: { status: 503, message: "Required dependencies are unavailable" },
  validation_failed: { status: 400, message: "Validation failed" },
  invalid_cursor: { status: 400, message: "Invalid cursor" },
  version_conflict: { status: 409, message: "Version mismatch" },
  username_invalid: { status: 400, message: "Invalid username" },
  username_reserved: { status: 400, message: "Username is reserved" },
  username_unavailable: { status: 409, message: "Username is unavailable" },
  handle_invalid: { status: 400, message: "Invalid handle" },
  handle_reserved: { status: 400, message: "Handle is reserved" },
  handle_change_cooldown: {
    status: 409,
    message: "You can change your hub handle once every 30 days",
  },
  handle_unavailable: { status: 400, message: "Handle already taken" },
  email_conflict: { status: 409, message: "Email already exists" },
  duplicate_resource: { status: 409, message: "Link already exists in this collection" },
  position_conflict: { status: 409, message: "Position is already used in this collection" },
  invalid_reorder: { status: 400, message: "Invalid resource order" },
  invalid_import: { status: 400, message: "Invalid import" },
  import_no_links: { status: 400, message: "No links found in that file" },
  import_too_many_links: { status: 413, message: "That file has more than 5,000 links" },
  imports_waiting: { status: 409, message: "Three imports are already waiting" },
  hub_unavailable: { status: 400, message: "No hub available" },
} as const;

export type ApiErrorCode = keyof typeof apiErrors;
export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === "string" && Object.hasOwn(apiErrors, value);
}
export type ValidationRule =
  | "required"
  | "string"
  | "integer"
  | "boolean"
  | "array"
  | "email"
  | "url"
  | "uuid"
  | "minimum"
  | "maximum"
  | "min_length"
  | "max_length"
  | "format"
  | "choice"
  | "min_items"
  | "max_items"
  | "nested"
  | "unique_items"
  | "unknown_field"
  | "invalid";
export interface ValidationIssue {
  /** DTO-declared path; * denotes an array element and $ an unspecified field. */
  field: string;
  rule: ValidationRule;
}
export type EmptyDetails = Record<string, never>;
export type ApiErrorDetails<C extends ApiErrorCode> = C extends "validation_failed"
  ? { issues: ValidationIssue[] }
  : C extends "dependencies_unavailable"
    ? { dependencies: DependencyStatus }
    : EmptyDetails;
export type ApiErrorPayload = {
  [C in ApiErrorCode]: { code: C; message: string; requestId: string; details: ApiErrorDetails<C> };
}[ApiErrorCode];
