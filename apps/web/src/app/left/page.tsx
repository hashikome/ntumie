import type { Metadata } from "next";
import { LocalTime } from "../../components/local-time";
import { queryValue } from "../../lib/http";

export const metadata: Metadata = { title: "Your account is scheduled for deletion" };

// After Leave Ntumie (prototype settings.js closeSection's leaving state): signed out, the deletion
// in 30 days; signing in before then shows it again, with Cancel deletion.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const on = queryValue((await searchParams).on, 40) ?? "";
  const date = Number.isFinite(Date.parse(on)) ? on : null;
  return (
    <div className="home3 settings">
      <div className="home-main">
        <h1 id="set-h">Your account is scheduled for deletion</h1>
        <section className="card set-card">
          <div>
            <b>
              {date ? (
                <>
                  Deleted on <LocalTime at={date} variant="day" />, in 30 days
                </>
              ) : (
                "Deleted in 30 days"
              )}
            </b>
            <p className="set-hint">
              You're signed out everywhere and your profile is gone; what you wrote in others' hubs
              shows your name, marked Deactivated. Changed your mind? Sign in before then and cancel
              it.
            </p>
          </div>
          <p>
            <a className="btn" href="/sign-in?returnTo=%2Fsettings%2Fleave">
              Sign in
            </a>{" "}
            <a className="btn quiet" href="/">
              Go to ntumie.link
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
