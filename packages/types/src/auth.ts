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
  /**
   * At `set-up` right after the emailed code: an account here waits for this proven address, with a
   * hub of its own (kept through a rebuild); signing up links it, and the person finds their hub.
   */
  waiting: boolean;
  /** At `done`: who is now signed in, and whether the account was just made. */
  /** `leaving`: they chose to leave; they land on their scheduled deletion, with Cancel deletion. */
  done: { userId: string; created: boolean; leaving: boolean } | null;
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

/**
 * Settings › Sign-in and security: the person's ways in, held by auth. `changesUntil` says until
 * when the session may change them without Confirm it's you first (null: confirm first).
 */
export interface SignInSettings {
  givenName: string;
  familyName: string;
  email: string;
  passkeys: { id: string; name: string; addedAt: string; lastUsedAt: string | null }[];
  password: { set: boolean; changedAt: string | null };
  authenticator: boolean;
  changesUntil: string | null;
}

/** The steps of Confirm it's you, inside a change's dialog. */
export const confirmSteps = ["choose", "totp", "email-code", "confirmed"] as const;
export type ConfirmStep = (typeof confirmSteps)[number];
export type ConfirmWay = "passkey" | "totp" | "password";

export interface ConfirmAnswer {
  step: ConfirmStep;
  /** At the start: the ways offered first (a passkey, the authenticator), else the password. */
  ways: ConfirmWay[] | null;
  /** WebAuthn options, after a passkey's were asked for. */
  passkey: Record<string, unknown> | null;
  /** After a code was emailed: how long it lasts, and when another may be sent. */
  sent: { expiresIn: number; resendAfter: number } | null;
}

/** A new authenticator app's set-up: the QR code's address and the key typed instead. */
export interface AuthenticatorSetup {
  uri: string;
  secret: string;
}

/** The hubs a person owns that have managers or editors: handed over or deleted before leaving. */
export interface LeaveBlockers {
  hubs: { id: string; name: string; handle: string }[];
}
