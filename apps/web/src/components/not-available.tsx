// A collection or hub this person can't open, said the same whether it is private, hidden or never
// existed (prototype renderRefused): the reader's sheet with one sentence and one way on. Signed
// out, it offers Sign in and comes back here; signed in, Go home.
export function NotAvailable({
  kind,
  signInHref,
}: {
  kind: "collection" | "hub";
  /** Signed out: where Sign in goes (and returns from). */
  signInHref?: string;
}) {
  return (
    <div className="doc-reader refused" data-reader>
      <div className="sheet-col">
        <article className="sheet" aria-labelledby="refused-h">
          <div className="doc">
            <h1 id="refused-h">Not available</h1>
            <p className="lead">
              {kind === "hub"
                ? "This hub isn't available, or it doesn't exist."
                : "This collection is private, or it doesn't exist."}{" "}
              {signInHref
                ? "If it was shared with you, sign in to open it."
                : "Ask the person who shared it with you."}
            </p>
            <p>
              {signInHref ? (
                <a className="btn primary" href={signInHref}>
                  Sign in
                </a>
              ) : (
                <a className="btn" href="/home">
                  Go home
                </a>
              )}
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}
