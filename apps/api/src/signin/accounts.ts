import { appError } from "../common/errors/app-exception";
import { Prisma } from "../generated/prisma/client";
import { completeSignup, prepareSignup } from "../modules/users/signup-onboarding";
import type { Names } from "./client";
import type { SignedIn } from "./oidc";

/**
 * How Ntumie shows a new person: their two names. Without names (an older account at auth) it is
 * empty and the handle is generated, so no public default reveals the address (account-onboarding.ts).
 */
function displayName(signedIn: SignedIn): string {
  return signedIn.names
    ? `${signedIn.names.givenName} ${signedIn.names.familyName}`.slice(0, 255)
    : "";
}

function nameColumns(names: Names | null) {
  return names ? { givenName: names.givenName, familyName: names.familyName } : {};
}

/**
 * The Ntumie person auth has just signed in (identity-sso.md, rules 1 and 5). Their own account at
 * auth first; else the person with that proved address and no account at auth yet, now linked; else
 * a new person. A link is never moved to another account at auth. On a first link, operator and
 * admin grants don't come across: the team is re-invited (Decision Log, 16 December 2026).
 */
export async function personFor(
  tx: Prisma.TransactionClient,
  signedIn: SignedIn,
): Promise<{ userId: string; created: boolean; accountState: string }> {
  // Someone leaving Ntumie signs in to see their scheduled deletion and cancel it: "leaving".
  const email = signedIn.email.toLowerCase();
  const linked = await tx.user.findUnique({
    where: { authSubject: signedIn.sub },
    select: { id: true, email: true, accountState: true, selfDeactivated: true },
  });
  if (linked) {
    // Auth holds the address and the names; an address changed there follows here, unless another
    // person here holds it.
    const taken =
      linked.email !== email &&
      (await tx.user.findUnique({ where: { email }, select: { id: true } })) !== null;
    await tx.user.update({
      where: { id: linked.id },
      data: { ...(taken ? {} : { email }), ...nameColumns(signedIn.names) },
    });
    return { userId: linked.id, created: false, accountState: stateOf(linked) };
  }
  const byAddress = await tx.user.findUnique({
    where: { email },
    select: { id: true, authSubject: true, accountState: true, selfDeactivated: true },
  });
  if (byAddress) {
    // Linked to another account at auth already: an address there moved away from this person.
    if (byAddress.authSubject !== null) throw appError("email_conflict");
    await tx.user.update({
      where: { id: byAddress.id },
      data: { authSubject: signedIn.sub, emailVerified: true, ...nameColumns(signedIn.names) },
    });
    await tx.teamMember.deleteMany({ where: { userId: byAddress.id } });
    return { userId: byAddress.id, created: false, accountState: stateOf(byAddress) };
  }
  const name = displayName(signedIn);
  const user = await tx.user.create({
    data: {
      email,
      name,
      ...(await prepareSignup(tx, name)),
      authSubject: signedIn.sub,
      emailVerified: true,
      ...nameColumns(signedIn.names),
    },
    select: { id: true, accountState: true },
  });
  await completeSignup(tx, user.id);
  return { userId: user.id, created: true, accountState: user.accountState };
}

/** Whether a write lost a race on a unique column (the same person signing in twice at once). */
export function lostRace(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const stateOf = (user: { accountState: string; selfDeactivated: boolean }) =>
  user.accountState === "inactive" && user.selfDeactivated ? "leaving" : user.accountState;
