/** The steps of signing in, creating an account or resetting a password through auth's service. */
export const signInSteps = ["choose", "totp", "confirm-email", "set-up", "done"] as const;
export type SignInStep = (typeof signInSteps)[number];

/** Each sign-in step's answer: what the next screen shows. */
export interface SignInAnswer {
  step: SignInStep;
  /** The address the step is for, as auth shows it. */
  email: string | null;
  /** WebAuthn options for the browser, after a passkey's options were asked for. */
  passkey: Record<string, unknown> | null;
  /** After an email was sent: how long its code lasts, and when another may be sent. */
  sent: { expiresIn: number; resendAfter: number } | null;
  /** At `done`: who is now signed in, and whether the account was just made. */
  done: { userId: string; created: boolean } | null;
}
export interface SignInEmailRequest {
  email: string;
}
export interface SignInPasswordRequest {
  password: string;
}
export interface SignInCodeRequest {
  code: string;
}
export interface SignInPasskeyRequest {
  /** The browser's credential, as `navigator.credentials` gave it (base64url fields). */
  credential: Record<string, unknown>;
}
/** A new account's first and last name, both required. */
export interface SignInNamesRequest {
  givenName: string;
  familyName: string;
}
export interface SignInSetupPasswordRequest extends SignInNamesRequest {
  password: string;
}
export interface ResetCheckRequest {
  token: string;
}
export interface ResetCompleteRequest {
  token: string;
  password: string;
}
