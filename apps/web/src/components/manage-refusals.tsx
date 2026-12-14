// Manage's two refusals (prototype manage.js render): a page outside the person's role says so
// instead of showing another page under its address; someone who neither runs a hub nor works for
// the service gets Not available, with the way to start a hub.
export function NotInRole() {
  return (
    <div className="mg-page">
      <h1 id="mg-h">Not available</h1>
      <section className="mg-card">
        <p>This page isn't part of your role here.</p>
        <p>
          <a className="btn" href="/manage">
            Go to Manage
          </a>
        </p>
      </section>
    </div>
  );
}

export function ManageUnavailable() {
  return (
    <div className="home3 settings">
      <div className="home-main mg-page">
        <h1 id="mg-h">Not available</h1>
        <section className="set-card">
          <p>
            Manage is for running a hub: who has access, comments, imports and the audit log. You
            don't run a hub. Start one from your picture's menu, or with your first collection.
          </p>
          <p>
            <a className="btn" href="/home">
              Go home
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
