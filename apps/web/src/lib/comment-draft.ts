import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { recoveryTtl } from "@ntumie/config/action-recovery";
import { webServerConfig } from "@ntumie/config/web-server";
import { cookies } from "next/headers";
import { recoveryRequest } from "./action-recovery";
import { serverCookie } from "./cookies";
import { isUuid } from "./validation";

// A comment written signed out, kept on the server while its writer signs in (15 minutes): the
// browser holds only an HttpOnly cookie with a random token. Back on the collection, the comment is
// in the box again for them to post; it is never posted for them.
export type CommentDraft = { collectionId: string; body: string; refs: string[] };

const name = "comment_draft";
// The store holds only opaque text: the draft is sealed here (AES-256-GCM under the web's secret).
const key = () =>
  createHash("sha256").update(`web-comment-draft:${webServerConfig().sourceSecret}`).digest();
function seal(draft: CommentDraft) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(draft)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
function open(sealed: string): Partial<CommentDraft> {
  const bytes = Buffer.from(sealed, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(),
  );
}

export async function keepCommentDraft(draft: CommentDraft) {
  const token = randomBytes(32).toString("hex");
  await recoveryRequest({ operation: "put", token, payload: seal(draft) });
  return serverCookie(name, token, recoveryTtl);
}

/** The draft for this collection, if one is waiting. */
export async function readCommentDraft(collectionId: string): Promise<CommentDraft | null> {
  const token = (await cookies()).get(name)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  try {
    const payload = await recoveryRequest({ operation: "get", token });
    const draft = payload ? open(payload) : null;
    if (!draft || draft.collectionId !== collectionId || typeof draft.body !== "string")
      return null;
    return {
      collectionId,
      body: draft.body,
      refs: (Array.isArray(draft.refs) ? draft.refs : []).filter(
        (ref): ref is string =>
          typeof ref === "string" && /^(section|item):/.test(ref) && isUuid(ref.split(":")[1]),
      ),
    };
  } catch {
    return null;
  }
}

/** Posted (or abandoned): the token is forgotten and its payload deleted. */
export async function clearCommentDraft() {
  const token = (await cookies()).get(name)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token))
    await recoveryRequest({ operation: "delete", token }).catch(() => undefined);
  return serverCookie(name, "", 0);
}
