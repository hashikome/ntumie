import { Fragment } from "react";
import { type ReaderView, readerHref } from "../lib/reader-view";
import { plural } from "../lib/words";

/** What a filter shows, with Clear: "Showing 3 links tagged soil and beds matching “bean”." The same
 * line in reading and Editing. */
export function FilterLine({ id, view, shown }: { id: string; view: ReaderView; shown: number }) {
  return (
    <p className="filter-n" role="status">
      {shown ? (
        <>
          Showing {plural(shown, "link")}
          {view.tags.length > 0 && (
            <>
              {" tagged "}
              {view.tags.map((tag, i) => (
                <Fragment key={tag}>
                  {i === 0 ? "" : i === view.tags.length - 1 ? " and " : ", "}
                  <b>{tag}</b>
                </Fragment>
              ))}
            </>
          )}
          {view.q && ` matching “${view.q}”`}
        </>
      ) : (
        "No links match."
      )}{" "}
      <a className="linkish" href={readerHref(id, view, { tags: [], q: "", find: false })}>
        Clear
      </a>
    </p>
  );
}
