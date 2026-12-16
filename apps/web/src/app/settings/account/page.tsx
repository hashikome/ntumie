import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountProfile } from "../../../components/account-profile";
import { FakeDoor } from "../../../components/fake-door";
import { FormNotice } from "../../../components/form-notice";
import { queryValue } from "../../../lib/http";
import { readOwnProfileResult } from "../../../lib/session";

export const metadata: Metadata = { title: "Account" };

// Settings › Account (prototype settings.js account()): the profile card, then Your data, with
// Download your data (on its way) and Leave Ntumie.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, result] = await Promise.all([searchParams, readOwnProfileResult()]);
  if (!result.ok && result.status === 401) redirect("/sign-in?returnTo=%2Fsettings%2Faccount");
  if (!result.ok)
    return (
      <>
        <h1 id="set-h">Account</h1>
        <section className="card set-card">
          <p className="set-hint">We couldn't load your account. Try again shortly.</p>
          <p>
            <a className="btn" href="/settings/account">
              Reload
            </a>
          </p>
        </section>
      </>
    );
  const since = new Date(result.data.createdAt).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <FormNotice code={queryValue(query.notice)} />
      <h1 id="set-h">Account</h1>
      <AccountProfile key={result.data.id} profile={result.data} since={since} />
      <section className="card set-card set-rows" aria-labelledby="dt-h">
        <h2 id="dt-h">Your data</h2>
        <p className="set-hint">Take a copy with you, or leave.</p>
        <div className="sw-row">
          <div>
            <span className="sw-l">Download your data</span>
            <span className="set-hint">Your collections, comments and account, in one file.</span>
          </div>
          <FakeDoor feature="data_download" returnTo="/settings/account" className="btn">
            Prepare
          </FakeDoor>
        </div>
        <div className="sw-row">
          <div>
            <span className="sw-l">Leave Ntumie</span>
            <span className="set-hint">Delete your account and your collections.</span>
          </div>
          <a className="btn mg-danger set-close" href="/settings/leave">
            Leave
          </a>
        </div>
      </section>
    </>
  );
}
