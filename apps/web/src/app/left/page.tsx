import type { Metadata } from "next";

export const metadata: Metadata = { title: "You've left Ntumie" };

// After Leave Ntumie (prototype settings.js closeSection's left state): signed out, the account gone.
export default function Page() {
  return (
    <div className="home3 settings">
      <div className="home-main">
        <h1 id="set-h">You've left Ntumie</h1>
        <section className="card set-card">
          <div>
            <b>Your account is deleted</b>
            <p className="set-hint">Your collections went with it. We've emailed you to say so.</p>
          </div>
          <p>
            <a className="btn" href="/">
              Go to ntumie.link
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
