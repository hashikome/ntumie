import { queryValue } from "./http";

/**
 * The words for a refused sign-in step, shown under the field it is about (prototype auth.js). The
 * same answer for a wrong password and an unknown address, so nothing tells which accounts exist.
 */
const words: Record<string, string> = {
  email: "Enter an email address like name@example.com.",
  "not-recognised": "That email and password don't match. Try again, or reset your password.",
  "wrong-code": "That code does not match. Open the newest email from Ntumie, or send another.",
  "wrong-totp": "That code does not match. Codes change every 30 seconds; try the current one.",
  expired: "That code has expired. Send another.",
  "too-many": "Too many tries. Wait a moment and try again.",
  "weak-password": "Use at least 12 characters.",
  "name-required": "Enter your first and last name.",
  "flow-expired": "That took too long. Start again.",
  "too-many-passkeys": "You have the most passkeys allowed.",
  suspended: "This account is suspended. Contact support if you think this is a mistake.",
  "email-conflict":
    "This email belongs to another Ntumie account. Contact support and we'll sort it out.",
  invalid: "Check what you entered and try again.",
  unavailable: "Signing in isn't available right now. Try again in a few minutes.",
};

/** The error a card was sent back with (`?error=`), worded, or null. */
export function signInError(
  query: Record<string, string | string[] | undefined>,
  rename: Record<string, string> = {},
): { name: string; message: string } | null {
  const name = queryValue(query.error, 40);
  if (!name) return null;
  const shown = rename[name] ?? name;
  return { name, message: words[shown] ?? words.unavailable };
}

/** The API's codes as the error names cards and Settings' dialogs word. */
export function errorOf(code: string) {
  if (code.startsWith("sign_in_")) return code.slice("sign_in_".length).replaceAll("_", "-");
  if (code === "email_conflict") return "email-conflict";
  if (code === "validation_failed" || code === "bad_request") return "invalid";
  return code === "too_many_requests" ? "too-many" : "unavailable";
}
