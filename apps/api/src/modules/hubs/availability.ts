import type { Prisma } from "../../generated/prisma/client";
import { inHubOf } from "./current-hub";

// Restrict the destination itself before pagination; references do not inherit holds. A hold and
// its owner's stopped account keep a collection out of sight for everyone outside its hub; the
// hub's own people (owner, managers, editors) keep working in it.
export function availableCollections(viewerId?: string): Prisma.CollectionWhereInput {
  const open: Prisma.CollectionWhereInput = {
    hub: { owner: { accountState: "active" } },
    OR: [{ hold: { is: null } }, { hold: { is: { active: false } } }],
  };
  return viewerId ? { OR: [{ hub: inHubOf(viewerId) }, open] } : open;
}
