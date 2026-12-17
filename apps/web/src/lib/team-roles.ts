import type { TeamRole } from "@ntumie/types";

/** A role on the service's team, as Manage names it. */
export const teamRoleLabel: Record<TeamRole, string> = {
  admin: "Admin",
  manager: "Manager",
  moderator: "Moderator",
};
