import type { SignInSettings } from "@ntumie/types";
import { queryValue } from "../lib/http";
import { NativeForm } from "./native-form";
import { FlowFoot } from "./settings-dialog";
import { PasskeyButton } from "./settings-passkey";

export type Query = Record<string, string | string[] | undefined>;

const words: Record<string, string> = {
  "wrong-code": "That code isn't right. Try again.",
  expired: "That code has expired. Send another.",
  "not-recognised": "That password doesn't match. Try again.",
  "too-many": "Too many tries. Wait a few minutes, then try again.",
  "weak-password": "Use at least 12 characters.",
  names: "Enter your first and last name.",
  email: "Enter an email address like name@example.com.",
  "same-email": "That's the email you sign in with now.",
  "needs-passkey": "Turning off the authenticator needs a passkey.",
  "last-way-in": "That's your only way to sign in. Add another first.",
  "flow-expired": "That took too long. Start again.",
  "hand-over": "First hand over or delete the hubs you own.",
  forbidden: "The service's admin can't leave. Hand admin to someone else first.",
  unavailable: "Something went wrong on our side. Try again.",
};
/** A refused step's words, from its `error`. */
export const settingsError = (query: Query) => {
  const name = queryValue(query.error, 40);
  return name ? (words[name] ?? words.unavailable) : "";
};

export const codeInput = {
  inputMode: "numeric",
  maxLength: 6,
  autoComplete: "one-time-code",
  spellCheck: false,
  required: true,
} as const;

export function Field(
  props: { id: string; label: string; error?: string } & Record<string, unknown>,
) {
  const { id, label, error, ...input } = props;
  return (
    <div className="set-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={id}
        {...input}
        {...(error ? { "aria-invalid": true, "aria-describedby": "cf-err" } : {})}
      />
    </div>
  );
}
export function Err({ text }: { text: string }) {
  return (
    <p className="set-err" id="cf-err" role="alert" hidden={!text}>
      {text}
    </p>
  );
}

/**
 * The way Confirm it's you asks for: the one chosen (`how`), else a passkey, else the authenticator,
 * else the password; never the password for someone with an authenticator.
 */
export function confirmWay(query: Query, s: SignInSettings): "passkey" | "totp" | "pw" {
  const asked = queryValue(query.how, 10);
  if (asked === "pw" && !s.authenticator) return "pw";
  if (asked === "totp" && s.authenticator) return "totp";
  return s.passkeys.length ? "passkey" : s.authenticator ? "totp" : "pw";
}

/**
 * Confirm it's you, inside the dialog that asked for it (prototype settings.js changeFlow and the
 * shared popup): a passkey or the authenticator confirms alone; without an authenticator, the
 * password and then a code emailed once it's right. `base` is the dialog's own address, which the
 * other ways keep.
 */
export function Confirm({
  change,
  query,
  s,
  next,
  close,
  base,
}: {
  change: string;
  query: Query;
  s: SignInSettings;
  next: string;
  close: string;
  base: Record<string, string>;
}) {
  const how = confirmWay(query, s);
  const id = queryValue(query.id, 64);
  const path = close.split("?")[0];
  const alt = (to: string, label: string) => (
    <a className="linkish" href={`${path}?${new URLSearchParams({ ...base, how: to })}`}>
      {label}
    </a>
  );
  const alts = [
    s.passkeys.length && how !== "passkey" ? alt("passkey", "Use your passkey instead") : null,
    s.authenticator && how !== "totp" ? alt("totp", "Use your authenticator app instead") : null,
    !s.authenticator && how === "passkey" ? alt("pw", "Use my password instead") : null,
  ].filter(Boolean);
  const error = settingsError(query);
  const lead = `You signed in a while ago. ${how === "passkey" ? "Use your passkey to carry on." : how === "totp" ? "Enter the code your authenticator app shows." : "Enter your password. We'll then email you a code."}`;
  const others = alts.length > 0 && (
    <p className="set-hint act-alts">
      {alts.map((a, i) => (
        <span key={String(i)}>
          {i > 0 && " · "}
          {a}
        </span>
      ))}
    </p>
  );
  if (how === "passkey")
    return (
      <>
        <p className="set-hint">{lead}</p>
        {others}
        <Err text={error} />
        <div className="sec-acts flow-foot">
          <a className="btn sm quiet" href={close}>
            Cancel
          </a>
          <PasskeyButton kind="confirm" label="Use passkey" next={next} />
        </div>
      </>
    );
  return (
    <NativeForm action="/forms/settings-confirm" className="cf-form">
      <input type="hidden" name="change" value={change} />
      <input type="hidden" name="way" value={how === "pw" ? "password" : "totp"} />
      {id && <input type="hidden" name="id" value={id} />}
      <p className="set-hint">{lead}</p>
      {how === "totp" ? (
        <Field id="code" label="Code from your authenticator app" error={error} {...codeInput} />
      ) : (
        <>
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={s.email}
            hidden
            readOnly
          />
          <Field
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            error={error}
          />
        </>
      )}
      {others}
      <Err text={error} />
      <FlowFoot close={close} verb={how === "pw" ? "Continue" : "Confirm"} />
    </NativeForm>
  );
}

/** The second screen of Confirm it's you with the password: the code emailed once it was right. */
export function ConfirmCode({
  change,
  query,
  s,
  close,
}: {
  change: string;
  query: Query;
  s: SignInSettings;
  close: string;
}) {
  const id = queryValue(query.id, 64);
  const error = settingsError(query);
  return (
    <NativeForm action="/forms/settings-confirm-code" className="cf-form">
      <input type="hidden" name="change" value={change} />
      {id && <input type="hidden" name="id" value={id} />}
      {queryValue(query.notice) === "code-sent" && (
        <p className="set-hint" role="status">
          We sent a new code.
        </p>
      )}
      <p className="set-hint">
        Enter the code we've just emailed to <b>{s.email}</b>. It works for 10 minutes.
      </p>
      <Field id="code" label="Code" error={error} {...codeInput} />
      <p className="set-hint">
        No email? Check your spam folder, or{" "}
        <button className="linkish" type="submit" name="resend" value="1" formNoValidate>
          send another code
        </button>
        .
      </p>
      <Err text={error} />
      <FlowFoot close={close} verb="Confirm" />
    </NativeForm>
  );
}
