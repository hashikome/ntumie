import { maxSearchLength } from "@ntumie/types";
import { Icon } from "../../../components/icon";
import { SlashFocus } from "../../../components/slash-key";
import { queryValue } from "../../../lib/http";

// Help's part of the bar (prototype renderLegal): Search Help in the middle, as Discover's search
// ("Help" beside the logo is the bar's own).
export default async function HelpBar({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = queryValue((await searchParams).q, maxSearchLength) ?? "";
  return (
    <div className="bar-middle">
      <search className="bar-search">
        <form className="field bar-q" action="/help/search" method="get">
          <Icon name="search" />
          <input
            type="search"
            name="q"
            aria-label="Search Help"
            placeholder="Search Help"
            defaultValue={q}
            maxLength={maxSearchLength}
          />
          <kbd>/</kbd>
        </form>
      </search>
      <SlashFocus target=".bar-q input" />
    </div>
  );
}
