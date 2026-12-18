import type { Prisma } from "../generated/prisma/client";

/** Verify identity's checks an account allows a day, and the answers that must match. */
export const identityChecksADay = 3;
export const identityMatchesNeeded = 2;

export type IdentityAnswers = { joined?: string; privateCollection?: string; last?: string };

const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const fold = (value: string) => value.trim().toLowerCase().replace(/^@/, "");

/** A month and year as people write them ("December 2026", "dec 2026", "12/2026"), or null. */
function monthOf(typed: string): string | null {
  const text = fold(typed);
  const year = text.match(/\b(20\d\d|19\d\d)\b/)?.[1];
  if (!year) return null;
  const rest = text.replace(year, " ");
  const named = months.findIndex((m) => new RegExp(`\\b${m.slice(0, 3)}[a-z]*\\b`).test(rest));
  const numbered = Number(rest.match(/\b(0?[1-9]|1[0-2])\b/)?.[1] ?? 0);
  const month = named >= 0 ? named + 1 : numbered;
  return month ? `${year}-${month}` : null;
}

/**
 * One typed answer against what the records hold: the whole value, after trimming and case-folding.
 * Never a part of one, so a fragment anyone could guess ("https", "gmail") matches nothing.
 */
function same(typed: string | undefined, known: string[]): boolean {
  const t = fold(typed ?? "");
  return !!t && known.includes(t);
}

/**
 * What the account's records hold for the three answers, never shown to anyone: when it joined; the
 * titles of the private collections in hubs it owns; who it last shared with (the newest share on a
 * collection in a hub it owns, or the newest collection invitation it sent) and the last link it
 * saved.
 */
async function recordsOf(db: Prisma.TransactionClient, userId: string) {
  const [person, privates, share, invitation, link] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } }),
    db.collection.findMany({
      where: { visibility: "private", hub: { ownerUserId: userId } },
      select: { title: true },
    }),
    db.collectionShare.findFirst({
      where: { collection: { hub: { ownerUserId: userId } } },
      orderBy: { createdAt: "desc" },
      select: { user: { select: { name: true, username: true } } },
    }),
    db.collectionInvitation.findFirst({
      where: { invitedById: userId },
      orderBy: { createdAt: "desc" },
      select: { email: true },
    }),
    db.resource.findFirst({
      where: { addedByUserId: userId, url: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { url: true },
    }),
  ]);
  const host = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const joined = person.createdAt;
  return {
    joined: `${joined.getUTCFullYear()}-${joined.getUTCMonth() + 1}`,
    privates: privates.map((c) => fold(c.title)),
    last: [
      share?.user.name,
      share?.user.username,
      invitation?.email,
      link?.url ?? undefined,
      link?.url ? host(link.url) : undefined,
    ].flatMap((v) => (v ? [fold(v)] : [])),
  };
}

/**
 * How many of the three answers match the account's records, the only thing Verify identity tells.
 * With no private collection, that answer can't match: the other two must.
 */
export async function identityMatches(
  db: Prisma.TransactionClient,
  userId: string,
  answers: IdentityAnswers,
): Promise<number> {
  const records = await recordsOf(db, userId);
  const joined = answers.joined ? monthOf(answers.joined) : null;
  return [
    joined !== null && joined === records.joined,
    same(answers.privateCollection, records.privates),
    same(answers.last, records.last),
  ].filter(Boolean).length;
}
