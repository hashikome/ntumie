import { collectionEditRequest } from "./collection-edit-request";
import { formPost } from "./form-server";
import { formReply } from "./http";

// Editing in the reader. Every change the editor makes is one of these, answered as JSON to its
// script; Editing needs JavaScript, so nothing here redirects. The API decides.
export async function collectionEditForm(request: Request, form: URLSearchParams) {
  const call = request.headers.get("accept")?.includes("application/json")
    ? collectionEditRequest(form)
    : null;
  if (!call) return formReply({ ok: false, status: 400, code: "validation_failed" });
  return formReply(await formPost(request, call.path, call.body, false, call.method));
}
