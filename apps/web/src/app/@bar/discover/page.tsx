import { maxSearchLength } from "@ntumie/types";
import { DiscoverField } from "../../../components/discover-field";
import { SlashFocus } from "../../../components/slash-key";
import { queryValue } from "../../../lib/http";

// Discover's part of the bar (prototype discover.js): its search in the middle, as Help's.
export default async function DiscoverBar({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = queryValue((await searchParams).q, maxSearchLength)?.trim() ?? "";
  return (
    <div className="bar-middle">
      <DiscoverField q={q} />
      <SlashFocus target=".bar-q input" />
    </div>
  );
}
