import { maxSearchLength } from "@ntumie/types";
import { Icon } from "../../../components/icon";
import { queryValue } from "../../../lib/http";

// Help's part of the bar (prototype renderLegal): "Help" beside the logo opens Help's front page,
// and Search Help sits in the middle, as Discover's search.
export default async function HelpBar({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = queryValue((await searchParams).q, maxSearchLength) ?? "";
  return (
    <div className="bar-help">
      <a className="btn quiet bar-sect" href="/help">
        Help
      </a>
      <search className="bar-search">
        <form className="field help-q" action="/help/search" method="get">
          <Icon name="search" />
          <input
            type="search"
            name="q"
            aria-label="Search Help"
            placeholder="Search Help"
            defaultValue={q}
            maxLength={maxSearchLength}
          />
        </form>
      </search>
    </div>
  );
}
