import { createHash, randomBytes } from "node:crypto";
import { publicOrigins } from "@ntumie/config/public-origins";

// What a hub invitation's and a hub transfer's emails share: a token that only the email carries (the
// database keeps its hash), and one accept page, where the token tells them apart.

export const newHubToken = () => randomBytes(32).toString("base64url");
export const hashHubToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const hubAcceptUrl = (token: string) =>
  new URL(`/invitations/accept#token=${token}`, publicOrigins(process.env).webOrigin).href;
