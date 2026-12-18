import type { Prisma } from "../generated/prisma/client";

/** Verify identity's checks an account allows a day and a week, and the answers that must match. */
export const identityChecksADay = 3;
export const identityChecksAWeek = 5;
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
const fold = (value: string) => value.trim().toLowerCase();
/** A link's whole address as people type it: without its scheme, a leading www. or a final slash. */
const address = (value: string) =>
  fold(value)
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");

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
 * What the account's records hold for the three answers, never shown to anyone, and none of it
 * public: when it joined; the titles of the private collections in hubs it owns; the email of who it
 * last shared with (the newest share on a collection in a hub it owns, or the newest collection
 * invitation it sent) and the whole address of the last link it saved in a private collection.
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
      select: { user: { select: { email: true } } },
    }),
    db.collectionInvitation.findFirst({
      where: { invitedById: userId },
      orderBy: { createdAt: "desc" },
      select: { email: true },
    }),
    db.resource.findFirst({
      where: { addedByUserId: userId, url: { not: null }, collection: { visibility: "private" } },
      orderBy: { createdAt: "desc" },
      select: { url: true },
    }),
  ]);
  const joined = person.createdAt;
  return {
    joined: `${joined.getUTCFullYear()}-${joined.getUTCMonth() + 1}`,
    privates: privates.map((c) => fold(c.title)),
    emails: [share?.user.email, invitation?.email].flatMap((v) => (v ? [fold(v)] : [])),
    link: link?.url ? address(link.url) : null,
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
    same(answers.last, records.emails) ||
      (records.link !== null && !!answers.last && address(answers.last) === records.link),
  ].filter(Boolean).length;
}
