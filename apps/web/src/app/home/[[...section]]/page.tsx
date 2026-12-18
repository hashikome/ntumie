import type { Collection, HubPage, SavedCollection, SharedCollection } from "@ntumie/types";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "../../../components/avatar";
import { FakeDoor } from "../../../components/fake-door";
import { Feedback } from "../../../components/feedback";
import { FormNotice } from "../../../components/form-notice";
import { HomeLibrary } from "../../../components/home-library";
import { HomeNav, type HomeSection } from "../../../components/home-nav";
import { HomeSubscriptions } from "../../../components/home-subscriptions";
import { Icon } from "../../../components/icon";
import { PickCards, pickUp } from "../../../components/pick-cards";
import { PublicHub } from "../../../components/public-hub";
import { type ApiPath, queryValue } from "../../../lib/http";
import { hubListPath, hubSort } from "../../../lib/hub-page";
import { serverRead } from "../../../lib/server-api";
import { readSession } from "../../../lib/session";
import { mySubscriptions } from "../../../lib/subscriptions";

export const metadata: Metadata = { title: "Your home" };
export const dynamic = "force-dynamic";

const sections: HomeSection[] = [
  "hub",
  "recent",
  "shared",
  "saved",
  "subscriptions",
  "communities",
];
const titles = {
  hub: "",
  recent: "Pick up where you left off",
  shared: "Shared with me",
  saved: "Saved",
  subscriptions: "Subscriptions",
  communities: "Communities",
} as const;

// Your home (prototype home.js): getting back to what you keep, what is shared with you, what you
// saved and the hubs you follow. With a current hub, the left list opens its page (as visitors see
// it), Recent, Shared with me, Saved, Subscriptions and Communities, then Manage. With no hub, the person's own banner, what to pick up, and
// the same lists below it.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parts = (await params).section ?? [];
  const asked = parts[0] as HomeSection | undefined;
  if (parts.length > 1 || (asked && !sections.includes(asked)) || asked === "hub") notFound();
  const path = asked ? `/home/${asked}` : "/home";
  const session = await readSession();
  if (!session) redirect(`/sign-in?returnTo=${encodeURIComponent(path)}`);
  const hub = session.hubs.find((row) => row.id === session.currentHubId) ?? null;
  // With no hub there is no hub page or Recent: the library starts at Shared with me.
  if (!hub && asked === "recent") redirect("/home");
  const section: HomeSection = asked ?? (hub ? "hub" : "shared");
  const query = await searchParams;
  const sort = hubSort(query.sort);
  const notice = queryValue(query.notice);
  const [shared, saved, subscriptions, page, own] = await Promise.all([
    serverRead<SharedCollection[]>("/api/v1/me/shared"),
    serverRead<SavedCollection[]>("/api/v1/me/saved"),
    mySubscriptions(),
    hub && section === "hub"
      ? serverRead<HubPage>(hubListPath(`/api/v1/hubs/${hub.id}`, sort, queryValue(query.cursor)))
      : null,
    hub && section === "recent"
      ? serverRead<Collection[]>(`/api/v1/hubs/${hub.id}/collections?limit=9` as ApiPath)
      : null,
  ]);
  if (page && !page.ok) return <Feedback error={page} resetPath={path} />;
  const nav = (
    <HomeNav
      hubName={hub?.name ?? null}
      current={section}
      shared={shared.ok ? shared.data.length : null}
      saved={saved.ok ? saved.data.length : null}
      subscriptions={subscriptions ? subscriptions.hubs.length : null}
    />
  );
  if (page?.ok)
    return (
      <div className="home3 home2">
        {nav}
        <div className="home-main">
          <PublicHub
            data={page.data}
            nextCursor={page.meta?.nextCursor}
            view="home"
            path="/home"
            sort={sort}
            notice={notice}
          />
        </div>
      </div>
    );
  const picks = (count: number) =>
    pickUp(
      own?.ok ? own.data : [],
      shared.ok ? shared.data : [],
      saved.ok ? saved.data : [],
      count,
    );
  const failed = (
    <p className="home-empty" role="status">
      This list couldn't load. <a href={path}>Try again</a>.
    </p>
  );
  const library =
    section === "shared" ? (
      shared.ok ? (
        <HomeLibrary
          kind="shared"
          items={shared.data}
          q={queryValue(query.q, 200) ?? ""}
          sort={sort}
          path={path}
        />
      ) : (
        failed
      )
    ) : section === "saved" ? (
      saved.ok ? (
        <HomeLibrary
          kind="saved"
          items={saved.data}
          q={queryValue(query.q, 200) ?? ""}
          sort={sort}
          path={path}
        />
      ) : (
        failed
      )
    ) : section === "subscriptions" ? (
      subscriptions ? (
        <HomeSubscriptions data={subscriptions} path={path} />
      ) : (
        failed
      )
    ) : (
      <div className="fake-door">
        <p>
          Communities are on the way: a hub's owner invites people into a group with its own
          collections, kept for a shared goal.
        </p>
        <FakeDoor feature="communities" returnTo={path} className="btn">
          Tell me when it's ready
        </FakeDoor>
      </div>
    );
  if (hub) {
    const recent = section === "recent" ? picks(9) : [];
    return (
      <div className="home3 home2">
        {nav}
        <div className="home-main">
          <FormNotice code={notice} />
          <h1 id="home-h" className="home-list-h">
            {titles[section]}
          </h1>
          {section !== "recent" ? (
            library
          ) : own && !own.ok ? (
            failed
          ) : recent.length ? (
            <PickCards picks={recent} />
          ) : (
            <p className="home-empty">Nothing to pick up yet.</p>
          )}
        </div>
      </div>
    );
  }
  const open = picks(3);
  return (
    <div className="home3 home2">
      {nav}
      <div className="home-main">
        <FormNotice code={notice} />
        <section className="banner" aria-labelledby="home-h">
          <div className="banner-id">
            <Avatar userId={session.userId} large />
            <div>
              <h1 id="home-h">{session.name}</h1>
              <p className="banner-by">@{session.username}</p>
            </div>
          </div>
          <p className="banner-about">
            Pick one idea you know well and add the first link that explains it. Your hub comes with
            it, and people can subscribe once you publish.
          </p>
          <p className="banner-acts">
            <a className="btn primary pill" href="/capture?new=1">
              <Icon name="plus" />
              Start a collection
            </a>
          </p>
        </section>
        {open.length > 0 && (
          <section className="picks-wrap" aria-labelledby="pick-h">
            <h2 id="pick-h" className="home-sec-h">
              Pick up where you left off
            </h2>
            <PickCards picks={open} />
          </section>
        )}
        <h2 className="home-list-h">{titles[section]}</h2>
        {library}
      </div>
    </div>
  );
}
