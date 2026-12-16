import type { LeaveBlockers, SignInSettings } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NativeForm } from "../../../components/native-form";
import { Confirm, ConfirmCode, settingsError } from "../../../components/settings-confirm";
import { FlowFoot, SettingsDialog } from "../../../components/settings-dialog";
import { queryValue } from "../../../lib/http";
import { serverRead } from "../../../lib/server-api";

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
  if ((!blockers.ok && blockers.status === 401) || (!settings.ok && settings.status === 401))
    redirect("/sign-in?returnTo=%2Fsettings%2Fleave");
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
          {owned.length ? (
            <button className="btn danger" type="button" disabled aria-describedby="leave-why">
              Leave Ntumie
            </button>
          ) : (
            <a className="btn danger" href="/settings/leave?ask=1">
              Leave Ntumie
            </a>
          )}
        </p>
        {owned.length > 0 && (
          <p className="set-hint" id="leave-why">
            First hand over or delete the hubs you own.
          </p>
        )}
      </section>
      {ask && owned.length === 0 && (
        <SettingsDialog title={fresh ? "Leave Ntumie" : "Confirm it's you"} close="/settings/leave">
          {fresh ? (
            <NativeForm action="/forms/settings-leave" className="cf-form">
              <p className="act-q">Leave Ntumie?</p>
              <p className="set-hint">
                Your account is deleted, with your collections. You can't undo this.
              </p>
              <FlowFoot close="/settings/leave" verb="Leave Ntumie" danger />
            </NativeForm>
          ) : queryValue(query.step) === "confirm-code" ? (
            <ConfirmCode change="leave" query={query} s={s} close="/settings/leave" />
          ) : (
            <Confirm
              change="leave"
              query={query}
              s={s}
              next="/settings/leave?ask=1"
              close="/settings/leave"
              base={{ ask: "1" }}
            />
          )}
        </SettingsDialog>
      )}
    </>
  );
}
