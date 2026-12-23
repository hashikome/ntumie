import { Icon } from "./icon";
import { ZoneInput } from "./zone-input";

// Export one collection (prototype openExport), for its owner and contributors: PDF (the default),
// Word or Markdown, one file at once. A popover and a plain form, so it works without a script.
const formats = [
  ["pdf", "PDF", "To read, print or send, looking the same everywhere."],
  ["docx", "Word", "To edit or reuse in your own document."],
  ["md", "Markdown", "Plain text with links, for notes apps."],
] as const;

export function ExportCollection({
  id,
  title,
  returnTo,
}: {
  id: string;
  title: string;
  returnTo: string;
}) {
  const popover = "export-collection";
  return (
    <>
      <button
        className="btn quiet icon"
        type="button"
        popoverTarget={popover}
        aria-label="Export"
        title="Export"
      >
        <Icon name="download" />
      </button>
      <div
        id={popover}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        aria-labelledby={`${popover}-h`}
      >
        <div className="share-head act-head">
          <h2 id={`${popover}-h`} className="act-q">
            Export “{title}”
          </h2>
          <button
            className="btn quiet icon"
            type="button"
            popoverTarget={popover}
            popoverTargetAction="hide"
            aria-label="Close"
          >
            <Icon name="x" />
          </button>
        </div>
        <p className="act-t">One file, to read, print or pass on.</p>
        <form className="act-form" action="/forms/collection-export" method="post">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <ZoneInput />
          <fieldset className="tf-radios">
            <legend>Format</legend>
            {formats.map(([value, label, hint]) => (
              <label key={value}>
                <input type="radio" name="format" value={value} defaultChecked={value === "pdf"} />
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="share-foot act-foot">
            <span />
            <span className="foot-end">
              <button
                className="btn quiet"
                type="button"
                popoverTarget={popover}
                popoverTargetAction="hide"
              >
                Cancel
              </button>
              <button className="btn primary" type="submit">
                Export
              </button>
            </span>
          </div>
        </form>
      </div>
    </>
  );
}
