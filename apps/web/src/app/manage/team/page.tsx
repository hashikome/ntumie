import type { TeamView } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { TeamList } from "../../../components/team-list";
import { queryValue } from "../../../lib/http";
import { listFilters } from "../../../lib/list-filters";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "Team · Manage" };
export const dynamic = "force-dynamic";

// Manage › Platform › Team (prototype service.js staff): admins and managers; the API checks again.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, session } = await manageAccess("team", "/manage/team");
  if (!allowed) return <NotInRole />;
  const [team, query] = await Promise.all([
    operatorRead<TeamView>("/api/v1/operations/team", "/manage/team"),
    searchParams,
  ]);
  if (!team.ok) return <OperatorFailure error={team} returnTo="/manage/team" />;
  return (
    <div className="mg-page">
      <FormNotice code={queryValue(query.notice, 64)} />
      <TeamList
        team={team.data}
        viewerId={session.userId}
        initial={listFilters(query, {
          role: ["admin", "manager", "moderator"],
          status: ["active", "invited"],
        })}
      />
    </div>
  );
}
