import type { TeamRole } from "@ntumie/types";

/** A role on the service's team, as Manage names it. */
export const teamRoleLabel: Record<TeamRole, string> = {
  admin: "Admin",
  manager: "Manager",
  moderator: "Moderator",
};

/** What each team role does, under its name wherever a role is chosen (Invite, Change role). */
export const teamRoleDoes: Record<TeamRole, string> = {
  admin: "Owns the service: the team, accounts, hubs and every report.",
  manager: "Hubs, accounts and moderators too, on your behalf.",
  moderator: "Works reports, and holds collections that break the rules.",
};
