import { runInNewContext } from "node:vm";
import type { App } from "supertest/types";
import type { PrismaService } from "../../src/database/prisma.service";
import { linkKey, newLinkNonce } from "../../src/modules/collections/link-key";
import { ensurePersonalHub } from "../../src/modules/hubs/hub-onboarding";
import { ensureOfficialHub } from "../../src/operations/official-hub";
import { signIn } from "../fixtures/sign-in";

// The approved prototype's own sample data, read from its scripts as the page reads them (data.js,
// docs.js, structure.js and state.js), so the seed never drifts from what the boards show.

type ProtoLink = {
  kind: "link";
  href: string;
  title: string;
  site?: string;
  desc?: string;
  note?: string;
  tags: string[];
  by?: string;
};
type ProtoItem = ProtoLink | { kind: "ref"; cid: string };
type ProtoSection = { id: string; title: string; about: string; items: ProtoItem[] };
type ProtoData = {
  people: Record<string, { id: string; name: string; username: string; plan?: string }>;
  hubs: Record<
    string,
    {
      id: string;
      name: string;
      handle: string;
      owner: string;
      about: string;
      managers?: string[];
      editors?: string[];
    }
  >;
  collections: {
    id: string;
    hub: string;
    title: string;
    about: string;
    visibility: "published" | "link" | "private";
    updated: string;
    age: number;
    contributors: string[];
    viewers: string[];
  }[];
  struct: Record<string, { lead: ProtoItem[]; sections: ProtoSection[] }>;
  threads: Record<
    string,
    {
      by: string;
      when: string;
      text: string;
      refs?: { type: string; id?: string; href?: string; section?: string }[];
      replies: { by: string; when: string; text: string }[];
      answer?: number;
    }[]
  >;
  saved: Record<string, string[]>;
  subs: Record<string, string[]>;
};

/** Evaluates the prototype's data scripts in a bare window, as the page loads them. */
export async function loadPrototypeData(base: string): Promise<ProtoData> {
  const window: Record<string, unknown> = { protoData: (seed: () => unknown) => seed() };
  for (const script of ["../ntumie/data.js", "docs.js", "structure.js", "state.js"]) {
    const response = await fetch(new URL(script, base));
    if (!response.ok)
      throw new Error(`The prototype's ${script} did not load (${response.status})`);
    runInNewContext(await response.text(), { window, console });
  }
  const nt = window.NT as Pick<ProtoData, "people" | "hubs" | "collections">;
  const store = window.STORE as Pick<ProtoData, "struct" | "threads" | "saved" | "subs">;
  return { ...nt, ...store };
}

export type Seeded = {
  /** Session tokens by prototype person id ("visitor" has none). */
  sessions: Record<string, string>;
  /** App collection ids by prototype collection id. */
  collections: Record<string, string>;
  /** Link-only collections' keys by prototype collection id. */
  linkKeys: Record<string, string>;
  /** Hub handles by prototype hub id. */
  handles: Record<string, string>;
};

/** A time the prototype writes as words ("today", "2 days ago", "1d", "2 weeks ago"), as a date. */
function ago(words: string): Date {
  const day = 24 * 60 * 60 * 1000;
  const match = /^(\d+)\s*(d|days?|weeks?|months?)\b/.exec(words);
  const days = match
    ? Number(match[1]) * (match[2].startsWith("w") ? 7 : match[2].startsWith("m") ? 30 : 1)
    : words === "yesterday"
      ? 1
      : 0;
  return new Date(Date.now() - days * day - 60 * 60 * 1000);
}

const emailOf = (person: string) =>
  person === "ntumie" ? "admin@ntumie.link" : `${person}@example.org`;

/** Writes the prototype's people, hubs, collections, shares, saves, subscriptions and threads. */
export async function seedPrototype(
  server: App,
  prisma: PrismaService,
  data: ProtoData,
  webOrigin: string,
): Promise<Seeded> {
  const users: Record<string, string> = {};
  const sessions: Record<string, string> = {};
  for (const person of Object.values(data.people)) {
    const signedIn = await signIn(
      server,
      { email: emailOf(person.id), name: person.name },
      {
        plan: person.plan === "premium" ? "premium" : undefined,
        authenticator: person.id === "ntumie" || person.id === "halima",
      },
    );
    users[person.id] = signedIn.id;
    sessions[person.id] = signedIn.token;
    await prisma.user.update({
      where: { id: signedIn.id },
      data: { name: person.name, username: person.username },
    });
  }
  await prisma.teamMember.create({ data: { userId: users.ntumie, role: "admin" } });
  await prisma.teamMember.create({ data: { userId: users.halima, role: "manager" } });
  if ((await ensureOfficialHub(prisma, webOrigin)) !== "created")
    throw new Error("The ntumie. hub was not created");

  const hubs: Record<string, string> = {};
  const handles: Record<string, string> = { ntumie: "ntumie" };
  for (const hub of Object.values(data.hubs)) {
    if (hub.id === "ntumie") continue;
    const made = await ensurePersonalHub(prisma, users[hub.owner]);
    await prisma.hub.update({
      where: { id: made.id },
      data: { name: hub.name, handle: hub.handle, description: hub.about },
    });
    hubs[hub.id] = made.id;
    handles[hub.id] = hub.handle;
    for (const [role, people] of [
      ["manager", hub.managers],
      ["editor", hub.editors],
    ] as const)
      for (const person of people ?? [])
        await prisma.hubMember.create({ data: { hubId: made.id, userId: users[person], role } });
  }

  const collections: Record<string, string> = {};
  const linkKeys: Record<string, string> = {};
  const own = data.collections.filter((c) => c.hub !== "ntumie" && hubs[c.hub]);
  for (const c of own) {
    const visibility = c.visibility === "published" ? "public" : c.visibility;
    const made = await prisma.collection.create({
      data: {
        hubId: hubs[c.hub],
        title: c.title,
        description: c.about,
        visibility,
        linkNonce: visibility === "link" ? newLinkNonce() : null,
        publishedAt: visibility === "public" ? new Date() : null,
        creatorUserId: users[data.hubs[c.hub].owner],
        createdAt: ago(`${c.age} days`),
        updatedAt: ago(c.updated),
      },
    });
    collections[c.id] = made.id;
    if (made.linkNonce) linkKeys[c.id] = linkKey(made.id, made.linkNonce);
  }
  // The story shares Starting a kitchen garden with Neema as a reader.
  const shares = (c: (typeof own)[number]) => [
    ...c.contributors.map((p) => [p, "contributor"] as const),
    ...[...c.viewers, ...(c.id === "starting" ? ["neema"] : [])].map((p) => [p, "viewer"] as const),
  ];
  for (const c of own)
    for (const [person, role] of shares(c))
      await prisma.collectionShare.create({
        data: { collectionId: collections[c.id], userId: users[person], role },
      });

  // Each collection's headings by the prototype's section id, and its links by address.
  const sections: Record<string, Record<string, string>> = {};
  const links: Record<string, Record<string, string>> = {};
  for (const c of own) {
    const struct = data.struct[c.id];
    if (!struct) continue;
    let position = 0;
    const ids: Record<string, string> = {};
    const urls: Record<string, string> = {};
    const add = async (item: ProtoItem) => {
      if (item.kind === "ref") {
        if (!collections[item.cid]) return;
        await prisma.resource.create({
          data: {
            collectionId: collections[c.id],
            kind: "collection_link",
            linkedCollectionId: collections[item.cid],
            position: position++,
          },
        });
        return;
      }
      await prisma.linkMetadata.upsert({
        where: { url: item.href },
        create: {
          url: item.href,
          title: item.title,
          description: item.desc,
          siteName: item.site,
          state: "ready",
          fetchedAt: new Date(),
        },
        update: {},
      });
      const resource = await prisma.resource.create({
        data: {
          collectionId: collections[c.id],
          kind: "external_link",
          url: item.href,
          note: item.note,
          addedByUserId: item.by ? users[item.by] : undefined,
          position: position++,
        },
      });
      urls[item.href] = resource.id;
      for (const [index, name] of item.tags.entries()) {
        const tag = await prisma.tag.upsert({ where: { name }, create: { name }, update: {} });
        await prisma.itemTag.create({
          data: { itemId: resource.id, tagId: tag.id, position: index },
        });
      }
    };
    for (const item of struct.lead) await add(item);
    for (const section of struct.sections) {
      const heading = await prisma.resource.create({
        data: {
          collectionId: collections[c.id],
          kind: "heading",
          titleOverride: section.title,
          sectionDescription: section.about || null,
          position: position++,
        },
      });
      ids[section.id] = heading.id;
      for (const item of section.items) await add(item);
    }
    sections[c.id] = ids;
    links[c.id] = urls;
  }

  for (const [cid, threads] of Object.entries(data.threads)) {
    if (!collections[cid]) continue;
    for (const thread of threads) {
      const section = thread.refs?.find((r) => r.type === "section")?.id;
      const link = thread.refs?.find((r) => r.type === "link")?.href;
      const top = await prisma.collectionComment.create({
        data: {
          collectionId: collections[cid],
          authorUserId: users[thread.by],
          body: thread.text,
          sectionId: section ? sections[cid]?.[section] : undefined,
          itemId: link ? links[cid]?.[link] : undefined,
          createdAt: ago(thread.when),
        },
      });
      for (const [index, reply] of thread.replies.entries())
        await prisma.collectionComment.create({
          data: {
            collectionId: collections[cid],
            authorUserId: users[reply.by],
            parentId: top.id,
            body: reply.text,
            accepted: thread.answer === index,
            createdAt: ago(reply.when),
          },
        });
    }
  }

  for (const [person, saved] of Object.entries(data.saved))
    for (const cid of saved)
      if (collections[cid])
        await prisma.collectionSave.create({
          data: {
            collectionId: collections[cid],
            userId: users[person],
            title: data.collections.find((c) => c.id === cid)?.title ?? "",
          },
        });
  for (const [person, subs] of Object.entries(data.subs))
    for (const hub of subs)
      if (hubs[hub])
        await prisma.hubSubscription.create({ data: { hubId: hubs[hub], userId: users[person] } });

  return { sessions, collections, linkKeys, handles };
}
