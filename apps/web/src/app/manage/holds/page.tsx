import type { HeldCollection, HoldCandidate, HoldsView } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { Icon } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperationPopup } from "../../../components/operation-popup";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";

export const metadata: Metadata = { title: "Holds · Manage" };
export const dynamic = "force-dynamic";

const holdText =
  "It disappears from Discover, its hub and its link for everyone outside the hub until it's released. Its hub's people still open it. Its owner is told, with your reason.";
const links = (n: number) => `${n} link${n === 1 ? "" : "s"}`;

/**
 * Manage › Holds (prototype service.js holds): find a public collection by its link or ID and hold
 * it; the held list, newest first, each row what the public saw when it was held. The team never
 * opens a held collection.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await manageAccess("holds", "/manage/holds")).allowed) return <NotInRole />;
  const query = await searchParams;
  const q = (queryValue(query.q, 2048) ?? "").trim();
  const cursor = queryValue(query.cursor, 4096);
  const params = new URLSearchParams({
    ...(q ? { q } : {}),
    ...(cursor ? { cursor } : {}),
  });
  const here = `/manage/holds${q ? `?${new URLSearchParams({ q })}` : ""}`;
  const result = await operatorRead<HoldsView>(
    `/api/v1/operations/holds${params.size ? `?${params}` : ""}` as ApiPath,
    here,
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo={here} />;
  const { found, held, total } = result.data;
  const next = result.meta?.nextCursor;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Holds</h1>
      <p className="set-hint mg-sub">
        A hold takes a public collection out of sight (Discover, its hub, its link) until it's
        released. Its hub's people can still open it.
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      <section className="card mg-card" aria-labelledby="hf-h">
        <h2 id="hf-h">Find a public collection</h2>
        <form method="get" action="/manage/holds" className="mg-filters op-find">
          <label className="sr-only" htmlFor="hd-q">
            Link or collection ID
          </label>
          <input
            id="hd-q"
            type="search"
            name="q"
            defaultValue={q}
            maxLength={2048}
            placeholder="Paste a link or collection ID"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn sm" type="submit">
            Find
          </button>
        </form>
        {q && !cursor && (found ? <Found c={found} /> : <NotFound />)}
      </section>
      <section className="card mg-card" aria-labelledby="hl-h">
        <h2 id="hl-h">
          Held <span className="mg-count">{total}</span>
        </h2>
        {held.length ? (
          <ul className="mg-rows">
            {held.map((h) => (
              <Held key={h.id} h={h} />
            ))}
          </ul>
        ) : (
          <p className="set-hint">Nothing is held.</p>
        )}
        {next && (
          <p className="au-more">
            <a className="btn" href={`/manage/holds?${new URLSearchParams({ cursor: next })}`}>
              More held collections
            </a>
          </p>
        )}
        <p className="set-hint">
          <Icon name="lock" /> A held row keeps what the public saw when it was held: its title, hub
          and size, with the reason, who and when. The team can't open a held collection.
        </p>
      </section>
    </div>
  );
}

function NotFound() {
  return (
    <p className="set-hint">
      No public collection has that link or ID. Only public collections can be held; anything else
      isn't shown here.
    </p>
  );
}

function Found({ c }: { c: HoldCandidate }) {
  return (
    <div className="op-found">
      <p className="pick-m">Public · as anyone sees it</p>
      <a className="pick-t" href={`/c/${c.id}`}>
        {c.title}
      </a>
      {c.description && <p className="pick-d">{c.description}</p>}
      <p className="pick-m">
        @{c.hubHandle} · <code>{c.id}</code> · {links(c.links)}
      </p>
      <div className="mg-acts">
        <OperationPopup
          action="collection.hold"
          targetId={c.id}
          version={c.version}
          href="/manage/holds"
          notice="hold-placed"
          opener="Hold"
          openerClass="btn sm mg-danger"
          question={`Hold “${c.title}”?`}
          text={holdText}
          danger
        />
      </div>
    </div>
  );
}

function Held({ h }: { h: HeldCollection }) {
  return (
    <li className="mg-row">
      <span className="mg-who">
        <b>{h.title}</b>
        <small>
          @{h.hubHandle} · {links(h.links)} · <code>{h.id}</code>
        </small>
        <small>
          Held <LocalTime at={h.heldAt} /> by {h.heldBy ?? "a former team member"}: {h.reason}
        </small>
      </span>
      <div className="mg-acts">
        <OperationPopup
          action="collection.release"
          targetId={h.id}
          version={h.version}
          href="/manage/holds"
          notice="hold-released"
          opener="Release"
          openerClass="btn sm"
          question={`Release “${h.title}”?`}
          text="It's public again, wherever its owner shared it. Its owner is told."
        />
      </div>
    </li>
  );
}
