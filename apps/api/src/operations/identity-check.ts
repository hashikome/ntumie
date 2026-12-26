import type { Prisma } from "../generated/prisma/client";

export type IdentityAnswers = { privateCollection?: string; sharedWith?: string; link?: string };

/** A saved link counts for this long: recent enough to remember, read off their own collection. */
const linkDays = 30;

const fold = (value: string) => value.trim().toLowerCase();

/**
 * A title Ntumie gave a collection made by saving a link ("Saved links, 7 Oct (2)", from
 * CaptureService.defaultTitle): anyone can guess it, so it never counts.
 */
const given = /^saved links, \d{1,2} [a-z]{3,4}( \(\d+\))?$/;

/**
 * A link's site as people type it ("garden.org", "https://www.garden.org/beds/", "Garden.org"): the
 * host without a leading www., or null when the text names no site.
 */
function siteOf(value: string): string | null {
  const text = fold(value);
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`);
    const host = url.hostname.replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/**
 * One typed answer against what the records hold: the whole value, after trimming and case-folding.
 * Never a part of one, so a fragment anyone could guess ("gmail") matches nothing.
 */
function same(typed: string | undefined, known: string[]): boolean {
  const t = fold(typed ?? "");
  return !!t && known.includes(t);
}

/**
 * A private collection no one but its owner has ever read: never shared, invited to, made public or
 * link, or in a hub with anyone else (`shared_at`, kept by triggers), and none of that now. Anyone
 * who has read a collection knows its title and its links, and their own address, so such a
 * collection would hand one collaborator, present or past, every answer.
 */
const onlyTheirs = (userId: string): Prisma.CollectionWhereInput => ({
  visibility: "private",
  sharedAt: null,
  hub: { ownerUserId: userId, members: { none: {} } },
  shares: { none: {} },
  invitations: { none: {} },
});

/**
 * What the account's records hold for the three answers, never shown to anyone. Each is something
 * the person recorded themselves and can read off their own collections, and none is public or seen
 * by the team: the titles of the private collections only they can read; every address they shared a
 * collection with or invited (to a collection or a hub); and the sites of the links they saved in the
 * last 30 days in collections only they can read. When they joined is not asked: it is Ntumie's own
 * record, shown to the team, and nothing the person would know.
 */
async function recordsOf(db: Prisma.TransactionClient, userId: string) {
  const since = new Date(Date.now() - linkDays * 86_400_000);
  const [privates, shares, collectionInvites, hubInvites, invitedMembers, links] =
    await Promise.all([
      db.collection.findMany({
        where: onlyTheirs(userId),
        select: { title: true },
      }),
      db.collectionShare.findMany({
        where: { collection: { hub: { ownerUserId: userId } } },
        select: { user: { select: { email: true } } },
        take: 500,
      }),
      db.collectionInvitation.findMany({
        where: { invitedById: userId },
        select: { email: true },
        take: 500,
      }),
      db.hubInvitation.findMany({
        where: { invitedById: userId },
        select: { email: true },
        take: 500,
      }),
      db.hubMember.findMany({
        where: { invitedById: userId },
        select: { user: { select: { email: true } } },
        take: 500,
      }),
      db.resource.findMany({
        where: {
          addedByUserId: userId,
          url: { not: null },
          createdAt: { gte: since },
          collection: onlyTheirs(userId),
        },
        select: { url: true },
        take: 500,
      }),
    ]);
  return {
    privates: privates.map((c) => fold(c.title)).filter((title) => !given.test(title)),
    emails: [
      ...shares.map((s) => s.user.email),
      ...collectionInvites.map((i) => i.email),
      ...hubInvites.map((i) => i.email),
      ...invitedMembers.map((m) => m.user.email),
    ].map(fold),
    sites: links.flatMap((r) => {
      const site = r.url ? siteOf(r.url) : null;
      return site ? [site] : [];
    }),
  };
}

/**
 * How many of the three answers match the account's records, the only thing Verify identity tells.
 * The title is the one answer no one else holds, so two matches must include it: without it, an
 * address and a site (both guessable by someone who knows them) count as one at most.
 */
export async function identityMatches(
  db: Prisma.TransactionClient,
  userId: string,
  answers: IdentityAnswers,
): Promise<number> {
  const records = await recordsOf(db, userId);
  const site = answers.link ? siteOf(answers.link) : null;
  const title = same(answers.privateCollection, records.privates);
  const others = [
    same(answers.sharedWith, records.emails),
    site !== null && records.sites.includes(site),
  ].filter(Boolean).length;
  return title ? 1 + others : Math.min(others, 1);
}
