import type { LeaveBlockers, SignInSettings } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AutoSubmit } from "../../../components/auto-submit";
import { LocalTime } from "../../../components/local-time";
import { NativeForm } from "../../../components/native-form";
import { Confirm, ConfirmCode, settingsError } from "../../../components/settings-confirm";
import { FlowFoot, SettingsDialog } from "../../../components/settings-dialog";
import { queryValue } from "../../../lib/http";
import { serverRead } from "../../../lib/server-api";
import { askedNonce, wasAsked } from "../../../lib/settings-forms";

export const metadata: Metadata = { title: "Leave Ntumie" };

/**
 * Leave Ntumie (prototype settings.js closeSection): Download your data first, then the hubs the
 * person owns that have managers or editors (each handed over or deleted first), then Leave Ntumie,
 * which asks "Leave Ntumie?" and, when the sign-in is older than 10 minutes, Confirm it's you.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, blockers, settings] = await Promise.all([
    searchParams,
    serverRead<LeaveBlockers>("/api/v1/me/leave"),
    serverRead<SignInSettings>("/api/v1/me/sign-in"),
  ]);
  if ((!blockers.ok && blockers.status === 401) || (!settings.ok && settings.status === 401)) {
    // Someone who chose to leave: their session reads only the scheduled deletion.
    const leaving = await serverRead<{ deletionOn: string }>("/api/v1/auth/deletion");
    if (leaving.ok) return <Scheduled on={leaving.data.deletionOn} />;
    redirect("/sign-in?returnTo=%2Fsettings%2Fleave");
  }
  if (!blockers.ok || !settings.ok)
    return (
      <>
        <h1 id="set-h">Leave Ntumie</h1>
        <section className="card set-card">
          <p className="set-hint">We couldn't load this page. Try again shortly.</p>
        </section>
      </>
    );
  const owned = blockers.data.hubs;
  const s = settings.data;
  const fresh = s.changesUntil !== null && Date.parse(s.changesUntil) > Date.now();
  const ask = queryValue(query.ask) === "1";
  const step = queryValue(query.step, 20);
  // Confirm it's you follows the answered question only; otherwise the question shows.
  const confirming =
    !fresh &&
    (step === "confirm" || step === "confirm-code") &&
    (await askedNonce("leave")) !== null;
  // A refused step of the dialog shows in it; a refusal of Leave itself, on the page.
  const error = ask ? "" : settingsError(query);
  return (
    <>
      <h1 id="set-h">Leave Ntumie</h1>
      {error && (
        <p className="form-notice error" role="alert">
          {error}
        </p>
      )}
      <section className="card set-card">
        <div>
          <b>Download your data first</b>
          <p className="set-hint">
            A copy of everything you own or wrote, to keep or to import elsewhere.
          </p>
        </div>
        <p>
          <a className="btn" href="/settings/account">
            Go to Download your data
          </a>
        </p>
      </section>
      {owned.length > 0 && (
        <section className="card set-card">
          <div>
            <b>Hubs you own</b>
            <p className="set-hint">Hand each to a manager, or delete it, before you leave.</p>
          </div>
          <ul className="sec-rows">
            {owned.map((h) => (
              <li key={h.id}>
                <div>
                  <b>{h.name}</b>
                  <span className="set-hint">@{h.handle}</span>
                </div>
                <NativeForm action="/forms/current-hub">
                  <input type="hidden" name="hubId" value={h.id} />
                  <input type="hidden" name="next" value="people" />
                  <button className="btn quiet" type="submit">
                    Hand over
                  </button>
                </NativeForm>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card set-card">
        <div>
          <b>Delete your Ntumie account</b>
          <p className="set-hint">
            Your profile, your collections and how you sign in are deleted. You can make a new
            account later with the same email, starting empty.
          </p>
        </div>
        <p>
          <a className="btn danger" href="/settings/leave?ask=1">
            Leave Ntumie
          </a>
        </p>
      </section>
      {ask && owned.length > 0 && (
        <SettingsDialog title="Leave Ntumie" close="/settings/leave">
          <p className="act-q">First hand over your hubs</p>
          <p className="set-hint">
            Before you leave, hand over or delete the hubs you own:{" "}
            {owned.map((h) => h.name).join(", ")}.
          </p>
          <div className="sec-acts flow-foot">
            <a className="btn sm primary" href="/settings/leave">
              OK
            </a>
          </div>
        </SettingsDialog>
      )}
      {ask && owned.length === 0 && (
        <SettingsDialog
          title={confirming ? "Confirm it's you" : "Leave Ntumie"}
          close="/settings/leave"
        >
          {fresh && (await wasAsked("leave", queryValue(query.go, 64))) ? (
            // Answered, then confirmed: it runs without asking again.
            <AutoSubmit action="/forms/settings-leave" />
          ) : confirming && step === "confirm-code" ? (
            <ConfirmCode change="leave" query={query} s={s} close="/settings/leave" />
          ) : confirming ? (
            <Confirm
              change="leave"
              query={query}
              s={s}
              next={`/settings/leave?${new URLSearchParams({ ask: "1", go: (await askedNonce("leave")) ?? "" })}`}
              close="/settings/leave"
              base={{ ask: "1", step: "confirm" }}
            />
          ) : (
            <NativeForm action="/forms/settings-leave" className="cf-form">
              <p className="act-q">Leave Ntumie?</p>
              <p className="set-hint">
                You're signed out at once and your profile is gone; what you wrote in others' hubs
                stays under your name, marked Deactivated. In 30 days your data is deleted, with how
                you sign in. Changed your mind? Sign in before then and cancel it.
              </p>
              <FlowFoot close="/settings/leave" verb="Leave Ntumie" danger />
            </NativeForm>
          )}
        </SettingsDialog>
      )}
    </>
  );
}

// Signed in within the 30 days (prototype settings.js closeSection): the date, Cancel deletion, Sign out.
function Scheduled({ on }: { on: string }) {
  const days = Math.max(1, Math.ceil((Date.parse(on) - Date.now()) / 86_400_000));
  return (
    <>
      <h1 id="set-h">Your account is scheduled for deletion</h1>
      <section className="card set-card">
        <div>
          <b>
            Deleted on <LocalTime at={on} variant="day" />, in {days} day{days === 1 ? "" : "s"}
          </b>
          <p className="set-hint">
            You're signed out everywhere and your profile is gone; what you wrote in others' hubs
            shows your name, marked Deactivated. After that date your data is deleted, with how you
            sign in, and can't be brought back.
          </p>
        </div>
        <div className="set-acts">
          <NativeForm action="/forms/settings-cancel-deletion">
            <button className="btn primary" type="submit">
              Cancel deletion
            </button>
          </NativeForm>
          <NativeForm action="/forms/sign-out">
            <button className="btn quiet" type="submit">
              Sign out
            </button>
          </NativeForm>
        </div>
      </section>
    </>
  );
}
