import type { HubRole } from "@ntumie/types";

/** How a hub role reads wherever people are listed (the switcher, People, Manage access, badges). */
export const hubRoleLabel: Record<HubRole, string> = {
  owner: "Owner",
  manager: "Manager",
  editor: "Editor",
};

/** What each hub role does, under its name wherever a role is chosen (Invite, Change role). */
export const hubRoleDoes: Record<HubRole, string> = {
  owner: "Owns the hub: its people, profile, every collection, and transferring or deleting it.",
  manager: "Runs the hub with you: its people, profile and every collection.",
  editor: "Makes and edits every collection in the hub, and deletes their own.",
};
