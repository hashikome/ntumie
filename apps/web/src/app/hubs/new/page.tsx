import { webServerConfig } from "@ntumie/config/web-server";
import { maxHubNameLength } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppForm } from "../../../components/app-form";
import { Icon } from "../../../components/icon";
import { StartHubCollection } from "../../../components/start-hub-collection";
import { queryValue } from "../../../lib/http";
import { visibilityFrom } from "../../../lib/read-settings";
import { readSession } from "../../../lib/session";

export const metadata: Metadata = { title: "Start a hub" };
export const dynamic = "force-dynamic";

// The link errors the last step reports back, under the link.
const linkErrors: Record<string, string> = {
  "link-invalid": "That isn't a web address. Paste a link that starts with https://",
  "link-not-public":
    "That address is not on the public web, so the people you share with couldn't open it.",
  "link-example": "That address is kept for examples and tests, so it can't be saved.",
};

// Start a hub (prototype auth.js newHub): a single-task page in two steps, its name, then its first
// collection (a hub never starts empty). The API makes both together; the name's checks here only
// save a trip, the API decides.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const name = (queryValue(query.name, 255) ?? "").trim();
  const session = await readSession();
  if (!session)
    redirect(
      `/sign-in?returnTo=${encodeURIComponent(`/hubs/new${name ? `?${new URLSearchParams({ name })}` : ""}`)}`,
    );
  const notice = queryValue(query.notice);
  const asked = query.step === "collection";
  // A hub the person runs (owns) by that name.
  const runs = session.hubs.some(
    (hub) => hub.role === "owner" && hub.name.toLowerCase() === name.toLowerCase(),
  );
  const nameError =
    asked && !name
      ? "Give your hub a name."
      : (asked && runs) || notice === "hub-name-taken"
        ? `You already run a hub called “${name}”.`
        : null;
  return (
    <div className="au au-newhub">
      <div className="au-col">
        {asked && !nameError ? (
          <StartHubCollection
            name={name}
            title={queryValue(query.title, 255) ?? ""}
            visibility={
              query.visibility
                ? visibilityFrom(queryValue(query.visibility) ?? null)
                : session.newCollectionVisibility
            }
            free={session.plan !== "premium"}
            notice={notice}
            linkError={notice ? linkErrors[notice] : undefined}
            origin={webServerConfig().publicOrigin}
          />
        ) : (
          <>
            <div className="au-top">
              <a className="btn quiet icon au-back" href="/home" aria-label="Back" title="Back">
                <Icon name="back" />
              </a>
              <p className="au-stepof">Step 1 of 2</p>
            </div>
            <h1 id="au-h" tabIndex={-1}>
              Start a hub
            </h1>
            <p className="au-lead">
              A hub holds collections under one name. It starts with its first one.
            </p>
            <AppForm className="au-form" action="/hubs/new" method="get" noValidate>
              <input type="hidden" name="step" value="collection" />
              <label className="au-lbl" htmlFor="nh-name">
                Name
              </label>
              <input
                className="au-in"
                id="nh-name"
                name="name"
                maxLength={maxHubNameLength}
                autoComplete="off"
                defaultValue={name}
                placeholder="For example: Seed swap"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? "nh-err" : undefined}
              />
              {nameError && (
                <p className="au-err" id="nh-err">
                  {nameError}
                </p>
              )}
              <button className="btn primary au-wide" type="submit">
                Continue
              </button>
            </AppForm>
          </>
        )}
      </div>
      <div className="au-mark" aria-hidden="true">
        ntumie.
      </div>
    </div>
  );
}
