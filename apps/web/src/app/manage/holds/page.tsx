import type { HeldCollection, HoldCandidate, HoldsView } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { Icon } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperationPopup } from "../../../components/operation-popup";
import { OperatorFailure } from "../../../components/operator-failure";
import { Facts, OpenRow, SentFilterBar } from "../../../components/people-list";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { collectionHoldText } from "../../../lib/manage-sections";
import { operatorRead } from "../../../lib/operator-read";
import { reasonParts } from "../../../lib/reason-parts";

export const metadata: Metadata = { title: "Holds · Manage" };
export const dynamic = "force-dynamic";

const links = (n: number) => `${n} link${n === 1 ? "" : "s"}`;

const heldCount = (n: number) => `${n} held collection${n === 1 ? "" : "s"}`;

/**
 * Manage › Holds (prototype service.js holds), as Hubs and Accounts: the count, one search, and rows
 * that open. The search narrows what's held (title, hub or reason); a pasted link or ID of a public
 * collection that isn't held shows it as a row with Hold. A held row keeps what the public saw when
 * it was held. The team never opens a held collection.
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
  const { found, held, total, matching } = result.data;
  const next = result.meta?.nextCursor;
  const rows = [
    found && !cursor ? <Found key={found.id} c={found} /> : null,
    ...held.map((h) => <Held key={h.id} h={h} />),
  ].filter(Boolean);
  return (
    <div className="mg-page">
      <h1 id="mg-h">Holds</h1>
      <p className="set-hint mg-sub">
        {q && matching !== total ? `${matching} of ` : ""}
        {heldCount(total)}
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      <SentFilterBar
        maxLength={2048}
        action="/manage/holds"
        method="get"
        placeholder="Title, hub, link or ID"
        q={q}
        values={{}}
        clearHref="/manage/holds"
        selects={[]}
      />
      {rows.length ? (
        <ul className="au-list op-list" aria-label="Held collections">
          {rows}
        </ul>
      ) : (
        <section className="card mg-card">
          {q ? (
            <>
              <p className="set-hint pf-none">Nothing held matches these filters.</p>
              <p className="set-hint">To hold one, paste the link or ID of a public collection.</p>
            </>
          ) : (
            <p className="set-hint">
              Nothing is held. To hold a public collection, paste its link or ID in Search.
            </p>
          )}
        </section>
      )}
      {next && (
        <p className="au-more">
          <a
            className="btn"
            href={`/manage/holds?${new URLSearchParams({ ...(q ? { q } : {}), cursor: next })}`}
          >
            More held collections
          </a>
        </p>
      )}
      <p className="set-hint">
        <Icon name="lock" /> A held collection keeps what the public saw when it was held: its
        title, hub and size, with the reason, who and when. The team can't open a held collection.
      </p>
    </div>
  );
}

const face = (
  <span className="avatar guest" aria-hidden="true">
    <Icon name="stack" />
  </span>
);

function Found({ c }: { c: HoldCandidate }) {
  return (
    <OpenRow
      group="holds"
      label={`${c.title}, public`}
      face={face}
      name={c.title}
      line={`@${c.hubHandle} · ${links(c.links)} · Public`}
      actions={
        <OperationPopup
          action="collection.hold"
          targetId={c.id}
          version={c.version}
          href="/manage/holds"
          done={`“${c.title}” held. It's out of sight until released.`}
          opener="Hold"
          openerClass="btn sm mg-danger"
          question={`Hold “${c.title}”?`}
          text={collectionHoldText}
          danger
        />
      }
    >
      <Facts
        title="Collection"
        items={[
          [
            "Title",
            <a key="title" href={`/c/${c.id}`}>
              {c.title}
            </a>,
          ],
          ["Hub", `@${c.hubHandle}`],
          ["Collection ID", <code key="id">{c.id}</code>],
          ["Size", links(c.links)],
        ]}
      />
      <Facts title="Hold" items={[["Status", "Public, as anyone sees it"]]} />
    </OpenRow>
  );
}

function Held({ h }: { h: HeldCollection }) {
  const [reason, details] = reasonParts(h.reason);
  return (
    <OpenRow
      group="holds"
      label={`${h.title}, held`}
      face={face}
      name={h.title}
      line={`@${h.hubHandle} · ${links(h.links)}`}
      end={<span className="mg-pill op-suspended">Held</span>}
      actions={
        <OperationPopup
          action="collection.release"
          targetId={h.id}
          version={h.version}
          href="/manage/holds"
          done={`“${h.title}” released. It's public again.`}
          opener="Release"
          openerClass="btn sm primary"
          question={`Release “${h.title}”?`}
          text="It's public again, wherever its owner shared it. Its owner is told."
        />
      }
    >
      <Facts
        title="Collection"
        items={[
          ["Title", h.title],
          ["Hub", `@${h.hubHandle}`],
          ["Collection ID", <code key="id">{h.id}</code>],
          ["Size", links(h.links)],
        ]}
      />
      <Facts
        title="Hold"
        items={[
          [
            "Status",
            <>
              Held by {h.heldBy ?? "a former team member"} <LocalTime at={h.heldAt} />.
              {reason ? ` Reason: ${reason}` : ""}
            </>,
          ],
          details && ["Reason details", details],
        ]}
      />
    </OpenRow>
  );
}
