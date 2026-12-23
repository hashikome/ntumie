import type { Collection } from "@ntumie/types";
import type { Metadata } from "next";
import { AnatomyArt } from "../components/anatomy-art";
import { FormNotice } from "../components/form-notice";
import { RouteArt } from "../components/route-art";
import { ShareOpen } from "../components/share-open";
import { queryValue } from "../lib/http";
import { kitchenGarden } from "../lib/kitchen-garden";
import { serverRead } from "../lib/server-api";

export const metadata: Metadata = {
  title: { absolute: "Ntumie · Good links belong together." },
  description:
    "Gather the resources that explain one idea, put them in order, and share one guide people can follow.",
};
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const notice = queryValue(query.notice);
  // Guides worth following are ranked by completeness, then saves (API); the
  // section is left out when there is none or Discover is unavailable.
  const guides = await serverRead<Collection[]>("/api/v1/discover/guides?limit=3");
  const featured = guides.ok ? guides.data.slice(0, 3) : [];
  return (
    <div className="brand-page pub" data-reader>
      <ShareOpen shareId={queryValue(query.via)} kind="site" />
      <section className="brand-band" aria-labelledby="landing-title">
        <div className="brand-hero">
          <div className="brand-intro">
            {notice === "signed-out" && <FormNotice code={notice} />}
            <h1 id="landing-title">Good links belong together.</h1>
            <p className="brand-lead">
              Gather the resources that explain one idea, put them in the order they make sense, and
              share one guide people can follow.
            </p>
            <div className="brand-actions">
              <a className="button band-solid" href="/start">
                Start a collection
              </a>
              <a
                className="button band-ghost"
                href={featured[0] ? `/c/${featured[0].id}` : "/discover"}
              >
                Read a guide
              </a>
            </div>
          </div>
          <RouteArt />
        </div>
      </section>

      <section className="anatomy" aria-labelledby="anatomy-title">
        <h2 id="anatomy-title">How to read a collection</h2>
        <p className="brand-section-lead">
          Every part has one job. Here is a sample collection, “{kitchenGarden.title}”, labelled.
        </p>
        <AnatomyArt />
      </section>

      {featured.length > 0 && (
        <section className="brand-guides" aria-labelledby="guides-title">
          <div className="brand-section-head">
            <h2 id="guides-title">Guides worth following</h2>
            <a href="/discover">Discover more</a>
          </div>
          <ul className="guide-cards">
            {featured.map((guide) => (
              <li key={guide.id}>
                <a className="guide-card" href={`/c/${guide.id}`}>
                  <span className="guide-card-text">
                    <b>{guide.title}</b>
                    {guide.description && <span>{guide.description}</span>}
                  </span>
                  {guide.sectionCount !== undefined && (
                    <em>
                      {guide.sectionCount} {guide.sectionCount === 1 ? "section" : "sections"}
                    </em>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
