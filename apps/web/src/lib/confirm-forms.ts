import "server-only";
import type { ConfirmAnswer } from "@ntumie/types";
import { formPost } from "./form-server";
import { formReply } from "./http";
import { readSession } from "./session";

/**
 * Confirm it's you, as the popup's script walks it (JSON in, JSON out): start, then one way's
 * answer: the device's passkey, the authenticator's code, or the password and then the code
 * emailed once it was right. Start also says where that code goes.
 */
const steps: Record<string, `/api/v1/me/sign-in/confirm/${string}`> = {
  "confirm-passkey-options": "/api/v1/me/sign-in/confirm/passkey/options",
  "confirm-passkey": "/api/v1/me/sign-in/confirm/passkey",
  "confirm-totp": "/api/v1/me/sign-in/confirm/totp",
  "confirm-password": "/api/v1/me/sign-in/confirm/password",
  "confirm-code": "/api/v1/me/sign-in/confirm/code",
};

async function start(request: Request) {
  const started = await formPost<ConfirmAnswer>(request, "/api/v1/me/sign-in/confirm/start", {});
  if (!started.ok) return formReply(started);
  const session = await readSession();
  const data: ConfirmAnswer & { email: string } = { ...started.data, email: session?.email ?? "" };
  return formReply({ ok: true, data });
}

function bodyOf(form: URLSearchParams) {
  if (form.has("credential")) {
    try {
      return { credential: JSON.parse(form.get("credential") ?? "") as unknown };
    } catch {
      return null;
    }
  }
  if (form.has("password")) return { password: (form.get("password") ?? "").slice(0, 1024) };
  return { code: (form.get("code") ?? "").replace(/\s/g, "").slice(0, 12) };
}

export async function confirmForm(action: string, request: Request, form: URLSearchParams) {
  if (action === "confirm-start") return start(request);
  if (!Object.hasOwn(steps, action)) return null;
  const body = action === "confirm-passkey-options" ? {} : bodyOf(form);
  if (!body) return formReply({ ok: false, code: "bad_request", status: 400 });
  return formReply(await formPost(request, steps[action], body));
}
