import { errorOf } from "./sign-in-errors";
import "server-only";
import type { SignInAnswer } from "@ntumie/types";
import { completeSignIn } from "./complete-sign-in";
import { flowCookie, formPost, readFlow, redirectResponse, sealFlow } from "./form-server";
import { type ApiPath, safeReturn } from "./http";
import { readPendingAction } from "./pending-action";
import { readSession } from "./session";
import { type SignInFlow, type SignInPurpose, signInLifetime } from "./sign-in-flow";
import { isDraftPath } from "./validation";

/**
 * Signing in, creating an account and resetting a password: each card's native form posts here,
 * the step goes to the API (which talks to auth), and the answer decides the next card. The API's
 * `signin` cookie carries auth's side; this web's `sign_in_flow` the address and where it leads.
 */

/** Where each step auth asks for is shown. */
const pages: Record<SignInAnswer["step"], string> = {
  choose: "/sign-in/how",
  totp: "/sign-in/second",
  "confirm-email": "/sign-up/code",
  "set-up": "/sign-up/create",
  done: "/home",
};

type Result = Awaited<ReturnType<typeof formPost<SignInAnswer>>>;

function keep(flow: SignInFlow) {
  return flowCookie(sealFlow(flow), Math.ceil(signInLifetime(flow.returnTo) / 1000));
}

/** The next card for an answer, or the person signed in and sent on (completeSignIn). */
async function next(request: Request, flow: SignInFlow, result: Result, notice?: string) {
  if (!result.ok) throw new Error("next() takes a step that worked");
  const answer = result.data;
  const kept: SignInFlow = {
    ...flow,
    email: answer.email ?? flow.email,
    waiting: answer.waiting || undefined,
    ...(answer.sent ? { retryAt: Date.now() + answer.sent.resendAfter * 1000 } : {}),
  };
  if (answer.step === "done") return completeSignIn(request, kept, result);
  // "known" says an address that came to create an account has one: only on the way to signing in.
  const shown = notice === "known" && answer.step !== "choose" ? undefined : notice;
  return redirectResponse(`${pages[answer.step]}${shown ? `?notice=${shown}` : ""}`, [
    ...(result.setCookies ?? []),
    keep(kept),
  ]);
}

/** A refused step back on its card, with the error the card shows; an ended flow starts again. */
function refused(result: Result, card: string, flow: SignInFlow | null, started = true) {
  if (result.ok) throw new Error("refused() takes a step that failed");
  if (result.code === "sign_in_flow_expired") {
    const returnTo = flow ? `returnTo=${encodeURIComponent(flow.returnTo)}&` : "";
    return redirectResponse(
      `${firstCard(flow?.intent ?? "sign-in", flow?.returnTo ?? "")}?${returnTo}error=flow-expired`,
      result.setCookies ?? [],
    );
  }
  // A refused resend holds its countdown for as long as the service asks.
  const held =
    started && flow && result.retryAfter
      ? [keep({ ...flow, retryAt: Date.now() + Math.min(result.retryAfter, 600) * 1000 })]
      : [];
  const join = card.includes("?") ? "&" : "?";
  return redirectResponse(`${card}${join}error=${errorOf(result.code)}`, [
    ...(result.setCookies ?? []),
    ...held,
  ]);
}

/** Where a flow starts: Start a collection's card for a waiting first link, else its intent's. */
function firstCard(intent: SignInFlow["intent"], returnTo: string) {
  return intent === "sign-up" && !isDraftPath(returnTo) ? "/sign-up" : "/sign-in";
}

/** Why someone is signing in, from where it leads: a waiting first link, an interrupted action. */
async function purposeOf(returnTo: string, asked: string | null): Promise<SignInPurpose> {
  if (isDraftPath(returnTo)) return "first-link";
  if ((await readPendingAction())?.target === returnTo) return "resume";
  return asked === "continue" ? "continue" : "sign-in";
}

const email = (form: URLSearchParams) => {
  const value = form.get("email")?.trim().toLowerCase() ?? "";
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
};
/** Both names from a card, or none: a set-up card after an invitation's asks for neither. */
export const names = (form: URLSearchParams) => {
  const givenName = (form.get("givenName") ?? "").trim().slice(0, 200);
  const familyName = (form.get("familyName") ?? "").trim().slice(0, 200);
  return givenName || familyName ? { givenName, familyName } : {};
};

async function step(
  request: Request,
  path: ApiPath,
  body: unknown,
  card: string,
  flow: SignInFlow | null,
  notice?: string,
) {
  if (!flow) return redirectResponse("/sign-in?error=flow-expired");
  const result = await formPost<SignInAnswer>(request, path, body, false);
  return result.ok ? next(request, flow, result, notice) : refused(result, card, flow);
}

/** A first step: an address that starts signing in, or creating an account (Start's too). */
async function start(request: Request, form: URLSearchParams, intent: SignInFlow["intent"]) {
  const returnTo = safeReturn(form.get("returnTo"));
  const back = `${firstCard(intent, returnTo)}?returnTo=${encodeURIComponent(returnTo)}`;
  const address = email(form);
  if (!address) return redirectResponse(`${back}&error=email`);
  const flow: SignInFlow = {
    intent,
    email: address,
    returnTo,
    purpose: await purposeOf(returnTo, form.get("purpose")),
    issued: Date.now(),
  };
  return begin(request, flow, back);
}

/**
 * Starts signing in or creating an account for a flow already decided (an invitation's card: the
 * invited address, the names given there); a refusal goes back to `back`.
 */
export async function begin(
  request: Request,
  flow: SignInFlow,
  back: string,
  given: { givenName: string; familyName: string } | null = null,
) {
  const result = await formPost<SignInAnswer>(
    request,
    flow.intent === "sign-up" ? "/api/v1/auth/sign-up" : "/api/v1/auth/sign-in",
    { email: flow.email, ...given },
    false,
  );
  return result.ok ? next(request, flow, result) : refused(result, back, flow, false);
}

export async function signInForm(
  action: string,
  request: Request,
  form: URLSearchParams,
): Promise<Response | null> {
  switch (action) {
    case "sign-in-email":
      return start(request, form, "sign-in");
    case "sign-up-email":
      return start(request, form, "sign-up");
    case "sign-in-password":
      return step(
        request,
        "/api/v1/auth/password",
        { password: form.get("password") ?? "" },
        "/sign-in/password",
        await readFlow(),
      );
    case "sign-in-totp":
      return step(
        request,
        "/api/v1/auth/totp",
        { code: (form.get("code") ?? "").replace(/\D/g, "") },
        "/sign-in/second",
        await readFlow(),
      );
    case "sign-up-code":
      return step(
        request,
        "/api/v1/auth/code",
        { code: (form.get("code") ?? "").replace(/\D/g, "") },
        "/sign-up/code",
        await readFlow(),
        // An address with an account already signs in: the code proved it, not the person.
        "known",
      );
    case "sign-up-resend":
      return step(
        request,
        "/api/v1/auth/code/resend",
        {},
        "/sign-up/code",
        await readFlow(),
        "resent",
      );
    case "sign-up-password":
      return step(
        request,
        "/api/v1/auth/setup/password",
        { ...names(form), password: form.get("password") ?? "" },
        "/sign-up/create?password=1",
        await readFlow(),
      );
    case "sign-in-finish": {
      // A passkey signed in from the page's script, which the API answered with the session.
      const flow = await readFlow();
      if (!flow || !(await readSession())) return redirectResponse("/sign-in?error=flow-expired");
      return completeSignIn(request, flow, {});
    }
    case "reset-request": {
      const address = email(form);
      if (!address) return redirectResponse("/sign-in/reset?error=email");
      const result = await formPost(request, "/api/v1/auth/reset", { email: address }, false);
      if (!result.ok) return refused(result as Result, "/sign-in/reset", null);
      const flow: SignInFlow = {
        intent: "sign-in",
        email: address,
        returnTo: "/home",
        purpose: "sign-in",
        issued: Date.now(),
      };
      return redirectResponse("/sign-in/reset?sent=1", [keep(flow)]);
    }
    case "reset-complete": {
      const token = form.get("token") ?? "";
      const card = `/sign-in/new-password?token=${encodeURIComponent(token)}`;
      const flow: SignInFlow = {
        intent: "sign-in",
        email: "",
        returnTo: "/home",
        purpose: "sign-in",
        issued: Date.now(),
      };
      const result = await formPost<SignInAnswer>(
        request,
        "/api/v1/auth/reset/complete",
        { token, password: form.get("password") ?? "" },
        false,
      );
      return result.ok
        ? next(request, flow, result, "password-changed")
        : refused(result, card, flow);
    }
    default:
      return null;
  }
}
