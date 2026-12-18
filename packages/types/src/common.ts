// Machine-token unions (lower_snake values per the casing convention).

export type ShareRole = "viewer" | "contributor";
/** Who can read a collection: anyone (public), anyone with its link (?k=<key>), or people added. */
export type Visibility = "public" | "link" | "private";
export type ResourceKind = "external_link" | "collection_link" | "heading";
export type ExportFormat = "markdown" | "pdf" | "docx";

/** Every invitation (the team's, a hub's, a collection's) lasts this many days; Resend starts it again. */
export const invitationDays = 7;
