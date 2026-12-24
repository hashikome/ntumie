import type { SignInSettings } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { AutoSubmit } from "../../../components/auto-submit";
import { CopyKey } from "../../../components/copy-key";
import { FormNotice } from "../../../components/form-notice";
import { Icon } from "../../../components/icon";
import { NativeForm } from "../../../components/native-form";
import {
  Confirm,
  ConfirmCode,
  codeInput,
  confirmWay,
  Err,
  settingsError as errorOf,
  Field,
  type Query,
} from "../../../components/settings-confirm";
import { FlowFoot, SettingsDialog } from "../../../components/settings-dialog";
import { PasskeyButton } from "../../../components/settings-passkey";
import { queryValue } from "../../../lib/http";
import { serverRead } from "../../../lib/server-api";
import { askedNonce, readTotpSetup, wasAsked } from "../../../lib/settings-forms";
import { longDate } from "../../../lib/time";

export const metadata: Metadata = { title: "Sign-in and security" };

const page = "/settings/security";
const href = (query: Record<string, string>) => `${page}?${new URLSearchParams(query)}`;

/** A row, as On this device's: a setting's name, one short line, its control on the right. */
function Row({ label, hint, children }: { label: string; hint: ReactNode; children?: ReactNode }) {
  return (
    <div className="sw-row">
      <div>
        <span className="sw-l">{label}</span>
        <span className="set-hint">{hint}</span>
      </div>
      {children}
    </div>
  );
}
/**
 * Settings › Sign-in and security (prototype settings.js securitySection): the sign-in details (full
 * name, email) and the ways to sign in (passkeys with Last used, the password, the authenticator).
 * Each change opens its dialog (`?change=`, its step in `step`), Confirm it's you first when the
 * sign-in is older than 10 minutes and nothing was confirmed since.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, result] = await Promise.all([
    searchParams,
    serverRead<SignInSettings>("/api/v1/me/sign-in"),
  ]);
  if (!result.ok && result.status === 401) redirect("/sign-in?returnTo=%2Fsettings%2Fsecurity");
  if (!result.ok)
    return (
      <>
        <h1 id="set-h">Sign-in and security</h1>
        <section className="card set-card">
          <p className="set-hint">We couldn't reach your sign-in details. Try again shortly.</p>
          <p>
            <a className="btn" href={page}>
              Reload
            </a>
          </p>
        </section>
      </>
    );
  const s = result.data;
  const fresh = s.changesUntil !== null && Date.parse(s.changesUntil) > Date.now();
  const pk = s.passkeys.length;
  const how = `You sign in ${pk && s.password.set ? "with a passkey or your password" : pk ? "with a passkey" : "with your password"}.`;
  const ways = pk + (s.password.set && s.authenticator ? 1 : 0);
  const change = queryValue(query.change, 20);
  return (
    <>
      <FormNotice code={queryValue(query.notice)} />
      <h1 id="set-h">Sign-in and security</h1>
      {!change && errorOf(query) && (
        <p className="form-notice error" role="alert">
          {errorOf(query)}
        </p>
      )}
      <section className="card set-card set-rows" aria-labelledby="ac-h">
        <h2 id="ac-h">Sign-in details</h2>
        <p className="set-hint">Changing these asks you to confirm it's you.</p>
        <Row
          label="Full name"
          hint={`${`${s.givenName} ${s.familyName}`.trim() || "No name yet"}, for your account's emails.`}
        >
          <a className="btn quiet" id="nm-open" href={href({ change: "name" })}>
            Change
          </a>
        </Row>
        <Row label="Email" hint={`${s.email}. You sign in with it.`}>
          <a className="btn quiet" id="em-open" href={href({ change: "email" })}>
            Change
          </a>
        </Row>
      </section>
      <section className="card set-card set-rows" aria-labelledby="sec-h">
        <h2 id="sec-h">Ways to sign in</h2>
        <p className="set-hint sec-how">
          {how}
          {ways === 1 ? " Add a second way in, so losing one doesn't lock you out." : ""}
        </p>
        <Row label="Passkeys" hint="Sign in with your fingerprint, face or PIN.">
          {pk < 10 && (
            <a className="btn" id="pk-add" href={href({ change: "passkey" })}>
              <Icon name="plus" />
              Add a passkey
            </a>
          )}
        </Row>
        {pk > 0 && (
          <ul className="sec-rows row-sub">
            {s.passkeys.map((k) => (
              <li key={k.id}>
                <Icon name="lock" />
                <div>
                  <span>{k.name}</span>
                  <span className="set-hint">
                    Added {longDate(k.addedAt)} ·{" "}
                    {k.lastUsedAt ? `Last used ${longDate(k.lastUsedAt)}` : "Not used yet"}
                  </span>
                </div>
                <a
                  className="btn quiet mg-danger"
                  href={href({ change: "passkey-remove", id: k.id })}
                  aria-label={`Remove passkey ${k.name}`}
                >
                  Remove
                </a>
              </li>
            ))}
          </ul>
        )}
        {pk >= 10 && (
          <p className="set-hint row-open">You have ten passkeys, the most an account can have.</p>
        )}
        <Row
          label="Password"
          hint={
            s.password.set
              ? `${s.password.changedAt ? `Changed ${longDate(s.password.changedAt)}. ` : ""}For devices without your passkey.`
              : "Not set. Add one for devices without your passkey."
          }
        >
          <a
            className={s.password.set ? "btn quiet" : "btn"}
            id="pw-open"
            href={href({ change: "password" })}
          >
            {s.password.set ? "Change" : "Set a password"}
          </a>
        </Row>
        <Row
          label="Authenticator app"
          hint={
            s.authenticator
              ? pk
                ? "On. Your password also asks for a code from your app."
                : "On. To move it to a new phone, choose Replace; turning it off needs a passkey."
              : "Off. A code from your phone, so a password alone can't sign in."
          }
        >
          {s.authenticator ? (
            <span className="hp-acts">
              <a className="btn quiet" id="totp-replace" href={href({ change: "replace" })}>
                Replace
              </a>
              {pk > 0 && (
                <a className="btn quiet" id="totp-off" href={href({ change: "totp-off" })}>
                  Turn off
                </a>
              )}
            </span>
          ) : fresh ? (
            <NativeForm action="/forms/settings-authenticator-begin">
              <button className="btn" id="totp-on" type="submit">
                Set up
              </button>
            </NativeForm>
          ) : (
            <a className="btn" id="totp-on" href={href({ change: "authenticator" })}>
              Set up
            </a>
          )}
        </Row>
      </section>
      {change && <ChangeDialog change={change} query={query} s={s} fresh={fresh} />}
    </>
  );
}

const titles: Record<string, string> = {
  name: "Change your full name",
  email: "Change your email",
  password: "Change your password",
  passkey: "Add a passkey",
  authenticator: "Set up your authenticator app",
  replace: "Replace your authenticator app",
  "passkey-remove": "Remove passkey",
  "totp-off": "Turn off authenticator",
};
const own: Record<string, string[]> = {
  name: ["name"],
  email: ["email", "email-code"],
  password: ["password"],
  passkey: ["add", "try"],
  authenticator: ["scan"],
  replace: ["current", "scan"],
  "passkey-remove": ["remove"],
  "totp-off": ["off"],
};

async function ChangeDialog({
  change,
  query,
  s,
  fresh,
}: {
  change: string;
  query: Query;
  s: SignInSettings;
  fresh: boolean;
}) {
  if (!(change in own)) return null;
  const close = page;
  const error = errorOf(query);
  const id = queryValue(query.id, 64);
  // Remove passkey's confirm steps follow its answered question only; otherwise the question shows.
  const answered = change !== "passkey-remove" || (await askedNonce(change, id)) !== null;
  const asked = answered ? queryValue(query.step, 20) : undefined;
  // Confirm it's you is due when the sign-in is old and no step of the change is under way. Replacing
  // the authenticator confirms with the current app's code, and turning it off with a passkey.
  // Remove passkey asks its question first; Confirm it's you follows when its answer is refused.
  const confirmDue =
    !fresh &&
    !["replace", "totp-off"].includes(change) &&
    (change !== "passkey-remove" || asked === "confirm");
  const viaPassword = confirmWay(query, s) === "pw" || asked === "confirm-code";
  const inSteps = ["name", "email", "password"].includes(change);
  // Just confirmed, the steps it took still count ("Step 3 of 3").
  const walked = fresh ? queryValue(query.done, 1) : null;
  const confirmSteps =
    confirmDue || asked === "confirm-code"
      ? viaPassword
        ? ["confirm", "confirm-code"]
        : ["confirm"]
      : walked === "2"
        ? ["confirm", "confirm-code"]
        : walked === "1"
          ? ["confirm"]
          : [];
  const steps = inSteps ? [...confirmSteps, ...own[change]] : own[change];
  const known = [...steps, "confirm-code", ...(change === "authenticator" ? ["begin"] : [])];
  const step = asked && known.includes(asked) ? asked : confirmDue ? "confirm" : own[change][0];
  const confirming = step === "confirm" || step === "confirm-code";
  const title =
    confirming && !inSteps
      ? "Confirm it's you"
      : change === "password" && !s.password.set
        ? "Set a password"
        : titles[change];
  const at = steps.indexOf(step) + 1;
  const firstOwn = own[change][0];
  const next =
    change === "passkey-remove"
      ? href({ change, go: (await askedNonce(change, id)) ?? "", ...(id ? { id } : {}) })
      : href({
          change,
          step: change === "authenticator" ? "begin" : firstOwn,
          done: "1",
          ...(id ? { id } : {}),
        });
  const shown = (body: ReactNode, back?: string) => (
    <SettingsDialog
      title={title}
      close={close}
      step={
        inSteps || change === "passkey" || change === "replace"
          ? { at, of: steps.length, back }
          : undefined
      }
    >
      {body}
    </SettingsDialog>
  );
  if (step === "confirm")
    return shown(
      <Confirm
        change={change}
        query={query}
        s={s}
        next={next}
        close={close}
        base={{ change, ...(id ? { id } : {}) }}
      />,
    );
  if (step === "confirm-code")
    return shown(<ConfirmCode change={change} query={query} s={s} close={close} />);

  if (change === "name")
    return shown(
      <NativeForm action="/forms/settings-name" className="cf-form">
        {walked && <input type="hidden" name="done" value={walked} />}
        <div className="acct-pair">
          <Field
            id="givenName"
            label="First name"
            autoComplete="given-name"
            defaultValue={s.givenName}
            required
            maxLength={200}
            error={error}
          />
          <Field
            id="familyName"
            label="Last name"
            autoComplete="family-name"
            defaultValue={s.familyName}
            required
            maxLength={200}
            error={error}
          />
        </div>
        <p className="set-hint">
          Your account's emails use it. People see your display name, in Account.
        </p>
        <Err text={error} />
        <FlowFoot close={close} verb="Save" />
      </NativeForm>,
    );
  if (change === "email" && step === "email-code") {
    const to = queryValue(query.to, 254) ?? "";
    return shown(
      <NativeForm action="/forms/settings-email-confirm" className="cf-form">
        {walked && <input type="hidden" name="done" value={walked} />}
        <input type="hidden" name="email" value={to} />
        <p className="set-hint">
          Enter the code we sent to <b>{to}</b>. It works for 10 minutes.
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
        <FlowFoot close={close} verb="Change email" />
      </NativeForm>,
      href({ change, step: "email", to }),
    );
  }
  if (change === "email")
    return shown(
      <NativeForm action="/forms/settings-email" className="cf-form">
        {walked && <input type="hidden" name="done" value={walked} />}
        <Field
          id="email"
          label="New email"
          type="email"
          autoComplete="email"
          required
          defaultValue={queryValue(query.to, 254) ?? ""}
          error={error}
        />
        <p className="set-hint">
          We'll send a code there, to check it's yours, and tell {s.email}.
        </p>
        <Err text={error} />
        <FlowFoot close={close} verb="Send a code" />
      </NativeForm>,
    );
  if (change === "password")
    return shown(
      <NativeForm action="/forms/settings-password" className="cf-form">
        {walked && <input type="hidden" name="done" value={walked} />}
        <input type="hidden" name="had" value={s.password.set ? "1" : "0"} />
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
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          aria-describedby="cf-pw-hint"
          error={error}
        />
        <p className="set-hint" id="cf-pw-hint">
          At least 12 characters. A few words together is easiest to remember.
        </p>
        <Err text={error} />
        <FlowFoot close={close} verb={s.password.set ? "Change password" : "Set password"} />
      </NativeForm>,
    );
  if (change === "passkey" && step === "try") {
    const name = queryValue(query.name, 100) ?? "This device";
    if (queryValue(query.worked) === "1")
      return shown(
        <>
          <p>
            <b>It works.</b>
          </p>
          <p className="set-hint">Next time, sign in with it: no password to type.</p>
          <div className="sec-acts start">
            <a className="btn sm primary" href={`${page}?notice=passkey-added`}>
              Done
            </a>
          </div>
        </>,
      );
    return shown(
      <>
        <p>
          <b>Your passkey is saved as {name}.</b>
        </p>
        <p className="set-hint">
          Try it now, the way you'll sign in next time, so you know it works before you need it.
        </p>
        <div className="sec-acts start">
          <PasskeyButton
            kind="try"
            label="Try it"
            next={href({ change, step: "try", name, worked: "1" })}
          />
          <a className="btn sm quiet" href={`${page}?notice=passkey-added`}>
            Later
          </a>
        </div>
      </>,
    );
  }
  if (change === "passkey")
    return shown(
      <>
        <p className="set-hint">
          Sign in with this device's fingerprint, face or PIN, without your password. Your device
          asks you to confirm.
        </p>
        <div className="sec-acts start">
          <PasskeyButton kind="add" label="Continue" next={href({ change, step: "try" })} />
          <a className="btn sm quiet" href={close}>
            Cancel
          </a>
        </div>
      </>,
    );
  if (change === "passkey-remove") {
    const key = s.passkeys.find((k) => k.id === id);
    if (!key) return null;
    const only = s.passkeys.length === 1;
    // Answered, then confirmed: it's removed without asking again.
    if (fresh && (await wasAsked("passkey-remove", queryValue(query.go, 64), key.id)))
      return shown(<AutoSubmit action="/forms/settings-passkey-remove" fields={{ id: key.id }} />);
    if (only && !s.password.set)
      return shown(
        <>
          <p className="act-q">Set a password first</p>
          <p className="set-hint">
            It's your only way to sign in. Set a password, then remove this passkey.
          </p>
          <div className="sec-acts flow-foot">
            <a className="btn sm quiet" href={close}>
              Cancel
            </a>
            <a className="btn sm primary" href={href({ change: "password" })}>
              Set a password
            </a>
          </div>
        </>,
      );
    return shown(
      <NativeForm action="/forms/settings-passkey-remove" className="cf-form">
        <input type="hidden" name="id" value={key.id} />
        <p className="act-q">{only ? "Remove your only passkey?" : `Remove ${key.name}?`}</p>
        <p className="set-hint">
          {only && !s.authenticator
            ? "It's your last extra protection: your password alone will sign you in."
            : "It stops signing you in at once. You still have another way in."}
        </p>
        <Err text={error} />
        <FlowFoot close={close} verb="Remove passkey" danger />
      </NativeForm>,
    );
  }
  if (change === "totp-off")
    return shown(
      <>
        <p className="act-q">Turn off your authenticator app?</p>
        <p className="set-hint">
          Signing in with your password will no longer ask for its code. Confirm with your passkey.
        </p>
        <Err text={error} />
        <div className="sec-acts flow-foot">
          <a className="btn sm quiet" href={close}>
            Cancel
          </a>
          <PasskeyButton
            kind="totp-off"
            label="Use passkey"
            next={`${page}?notice=authenticator-off`}
          />
        </div>
      </>,
    );
  if (change === "replace" && step === "current")
    return shown(
      <NativeForm action="/forms/settings-authenticator-replace" className="cf-form">
        <input type="hidden" name="change" value="replace" />
        {!fresh && <input type="hidden" name="confirm" value="1" />}
        <p className="set-hint">
          Enter the code your current app shows. It keeps working until you replace it.
        </p>
        <Field id="code" label="Code from your current app" error={error} {...codeInput} />
        <p className="set-hint">
          Lost your current app?{" "}
          <a className="linkish" href="/help/contact?about=lost-authenticator">
            contact support
          </a>
          .
        </p>
        <Err text={error} />
        <FlowFoot close={close} verb="Continue" />
      </NativeForm>,
    );
  // The authenticator's scan step, after its set-up began (or, from Confirm it's you, begins now).
  if (step === "begin") return shown(<AutoSubmit action="/forms/settings-authenticator-begin" />);
  const setup = await readTotpSetup();
  if (!setup)
    return shown(
      <>
        <p className="set-hint">That took too long. Start again.</p>
        <div className="sec-acts flow-foot">
          <a className="btn sm primary" href={close}>
            Close
          </a>
        </div>
      </>,
    );
  const showKey = queryValue(query.key) === "1";
  const replacing = change === "replace";
  return shown(
    <NativeForm action="/forms/settings-authenticator" className="cf-form">
      <input type="hidden" name="change" value={change} />
      <div className="acct-scan">
        <QRCodeSVG
          value={setup.uri}
          size={152}
          marginSize={2}
          className="acct-qr"
          title="QR code for your authenticator app"
        />
      </div>
      <p className="set-hint">
        Scan it with your {replacing ? "new " : ""}authenticator app, then enter the code it shows.
      </p>
      {showKey ? (
        <>
          <p className="set-hint">Or enter this setup key in the app, and pick time-based:</p>
          <p className="sec-key">
            <code>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>{" "}
            <CopyKey secret={setup.secret} />
          </p>
        </>
      ) : (
        <p className="set-hint">
          Can't scan it?{" "}
          <a className="linkish" href={href({ change, step: "scan", key: "1" })}>
            Use a setup key instead
          </a>
        </p>
      )}
      <div className="sec-code">
        <label htmlFor="code">Code from the app</label>
        <input
          id="code"
          name="code"
          {...codeInput}
          {...(error ? { "aria-invalid": true, "aria-describedby": "cf-err" } : {})}
        />
      </div>
      <Err text={error} />
      <FlowFoot close={close} verb={replacing ? "Replace" : "Turn on"} />
    </NativeForm>,
    replacing ? href({ change, step: "current" }) : undefined,
  );
}
