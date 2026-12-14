import type { HubRole } from "@ntumie/types";

/** How a hub role reads wherever people are listed (the switcher, People, Manage access, badges). */
export const hubRoleLabel: Record<HubRole, string> = {
  owner: "Owner",
  manager: "Manager",
  editor: "Editor",
};
