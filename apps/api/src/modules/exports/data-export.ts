import { auditActionLabels } from "@ntumie/types";
import { strToU8, Zip, ZipDeflate } from "fflate";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { calendarDay } from "src/common/utils/time-zone";
import type { PrismaService } from "src/database/prisma.service";
import type { CollectionPolicyService } from "../hubs/collection-policy.service";
import { loadExport, measureExport } from "./export-loader";
import { collectionUrl } from "./render";
import { CSV_HEADER, csvLine, csvRows } from "./renderers/csv.renderer";

/** Rows read at a time from the person's comments and audit events, so neither is held whole. */
const PAGE = 1000;

type Push = (chunk: Uint8Array) => void;
/** A collection too big to write in one batch: the copy fails, as a hub export does. */
export class DataTooBig extends Error {}

const README = `Your Ntumie data

collections.csv  The collections in hubs you own, and those you made in other hubs: one row per
                 link, with its section, title, tags and note. It imports back into Ntumie
                 (Manage › Tools › Import), and into most bookmark managers.
comments.csv     Your comments and replies that are still shown.
saved.csv        The collections you saved.
subscriptions.csv  The hubs you subscribe to.
account.json     Your account, and every hub you own, manage or edit, with your role in it.
audit-log.csv    What you did on Ntumie, as the audit log records it.

Times are in UTC.
`;

// Download your data: everything that is the person's, as they can see it now, in one zip of
// plain files, each written as it is read. A collection, a save or a comment's collection the
// person can no longer open keeps only what is theirs: its title is left out.
export async function writeDataExport(
  prisma: PrismaService,
  policy: CollectionPolicyService,
  user: AuthUser,
  zone: string,
  askedAt: Date,
  push: Push,
): Promise<{ filename: string }> {
  const person = await prisma.user.findUniqueOrThrow({
    where: { id: user.userId },
    select: { name: true, username: true, email: true, timeZone: true, createdAt: true },
  });
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    push(chunk);
  });
  const file = (name: string) => {
    const entry = new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    return {
      write: (text: string) => entry.push(strToU8(text)),
      end: () => entry.push(new Uint8Array(0), true),
    };
  };
  const readable = async (ids: string[]) => {
    const rows = await prisma.collection.findMany({ where: { id: { in: [...new Set(ids)] } } });
    const access = await policy.resolveMany(rows, user);
    return new Map(rows.filter((c) => access.get(c.id)?.canRead).map((c) => [c.id, c]));
  };
  const titleOf = (open: Map<string, { title: string }>, id: string | null) =>
    (id && open.get(id)?.title) || "";

  // collections.csv: Export's own CSV, so it imports back.
  const mine = await prisma.collection.findMany({
    where: { OR: [{ hub: { ownerUserId: user.userId } }, { creatorUserId: user.userId }] },
    orderBy: [{ hubId: "asc" }, { updatedAt: "desc" }, { id: "asc" }],
  });
  const open = await readable(mine.map((c) => c.id));
  const measured = await measureExport(
    prisma,
    mine.filter((c) => open.has(c.id)),
  );
  if (measured.tooBig) throw new DataTooBig();
  const collections = file("collections.csv");
  collections.write(CSV_HEADER);
  for (const batch of measured.batches)
    for (const collection of await loadExport(prisma, policy, user, batch))
      collections.write(csvRows(collection));
  collections.end();

  const comments = file("comments.csv");
  comments.write(`${csvLine(["collection", "kind", "when", "text"])}\n`);
  for (let after: string | undefined; ; ) {
    const page = await prisma.collectionComment.findMany({
      where: {
        authorUserId: user.userId,
        state: "visible",
        hiddenByTeam: false,
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: PAGE,
      select: { id: true, collectionId: true, parentId: true, body: true, createdAt: true },
    });
    if (!page.length) break;
    const titles = await readable(page.map((c) => c.collectionId));
    for (const c of page)
      comments.write(
        `${csvLine([titleOf(titles, c.collectionId), c.parentId ? "reply" : "comment", c.createdAt.toISOString(), c.body])}\n`,
      );
    after = page.at(-1)?.id;
  }
  comments.end();

  const saves = await prisma.collectionSave.findMany({
    where: { userId: user.userId },
    orderBy: { savedAt: "asc" },
    select: { collectionId: true, title: true, savedAt: true },
  });
  const savedOpen = await readable(saves.map((s) => s.collectionId));
  const savedHubs = await prisma.hub.findMany({
    where: { id: { in: [...new Set([...savedOpen.values()].map((c) => c.hubId))] } },
    select: { id: true, name: true },
  });
  const hubName = new Map(savedHubs.map((h) => [h.id, h.name]));
  const saved = file("saved.csv");
  saved.write(`${csvLine(["collection", "hub", "link", "saved"])}\n`);
  for (const s of saves) {
    const c = savedOpen.get(s.collectionId);
    saved.write(
      `${csvLine([
        c?.title ?? s.title,
        c ? hubName.get(c.hubId) : "",
        c ? collectionUrl(c.id) : "",
        s.savedAt.toISOString(),
      ])}\n`,
    );
  }
  saved.end();

  const subscriptions = await prisma.hubSubscription.findMany({
    where: { userId: user.userId, hub: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: { muted: true, createdAt: true, hub: { select: { name: true, handle: true } } },
  });
  const subs = file("subscriptions.csv");
  // Handles without their @, which a spreadsheet would take for a formula.
  subs.write(`${csvLine(["hub", "handle", "muted", "since"])}\n`);
  for (const s of subscriptions)
    subs.write(
      `${csvLine([s.hub.name, s.hub.handle, s.muted ? "yes" : "no", s.createdAt.toISOString()])}\n`,
    );
  subs.end();

  const [owned, roles] = await Promise.all([
    prisma.hub.findMany({
      where: { ownerUserId: user.userId },
      orderBy: { createdAt: "asc" },
      select: { name: true, handle: true, description: true, deletedAt: true },
    }),
    prisma.hubMember.findMany({
      where: { userId: user.userId, hub: { ownerUserId: { not: user.userId } } },
      orderBy: { createdAt: "asc" },
      select: { role: true, hub: { select: { name: true, handle: true, deletedAt: true } } },
    }),
  ]);
  const account = file("account.json");
  account.write(
    `${JSON.stringify(
      {
        name: person.name,
        username: person.username,
        email: person.email,
        timeZone: person.timeZone,
        joined: person.createdAt.toISOString(),
        hubs: [
          ...owned.map((h) => ({ ...hubOf(h), description: h.description, role: "owner" })),
          ...roles.map((m) => ({ ...hubOf(m.hub), role: m.role })),
        ],
      },
      null,
      2,
    )}\n`,
  );
  account.end();

  // The person's own events: what they did, never the team's records about them.
  const audit = file("audit-log.csv");
  audit.write(`${csvLine(["when", "action", "hub", "collection"])}\n`);
  const labels: Record<string, string> = auditActionLabels;
  for (let after: string | undefined; ; ) {
    const page = await prisma.auditLog.findMany({
      where: {
        actorUserId: user.userId,
        category: { in: ["content", "authentication"] },
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: PAGE,
      select: { id: true, createdAt: true, action: true, hubId: true, collectionId: true },
    });
    if (!page.length) break;
    const titles = await readable(page.flatMap((e) => (e.collectionId ? [e.collectionId] : [])));
    const hubs = await prisma.hub.findMany({
      where: { id: { in: [...new Set(page.flatMap((e) => (e.hubId ? [e.hubId] : [])))] } },
      select: { id: true, handle: true },
    });
    const handle = new Map(hubs.map((h) => [h.id, h.handle]));
    for (const e of page)
      audit.write(
        `${csvLine([
          e.createdAt.toISOString(),
          labels[e.action] ?? e.action,
          e.hubId ? handle.get(e.hubId) : "",
          titleOf(titles, e.collectionId),
        ])}\n`,
      );
    after = page.at(-1)?.id;
  }
  audit.end();

  const readme = file("README.txt");
  readme.write(README);
  readme.end();
  zip.end();
  return {
    filename: `ntumie-data-${person.username}-${calendarDay(askedAt, zone)}.zip`,
  };
}

const hubOf = (hub: { name: string; handle: string; deletedAt: Date | null }) => ({
  name: hub.name,
  handle: `@${hub.handle}`,
  ...(hub.deletedAt ? { deleted: hub.deletedAt.toISOString() } : {}),
});
