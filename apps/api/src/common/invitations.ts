import { invitationDays } from "@ntumie/types";

/** Every invitation's lifetime (the team's, a hub's, a collection's), as auth's; Resend starts it again. */
export const invitationLifetime = invitationDays * 86_400_000;
