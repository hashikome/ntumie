import { afterEach, expect, it, mock } from "bun:test";
import { failure } from "../src/lib/http";

// The accept page's server actions, with the API's answers and the browser's cookies stood in.
process.env.WEB_SOURCE_SECRET ??= "invitation-open-test-secret-0123456789";
const jar = new Map<string, string>();
let answers: Record<string, () => unknown> = {};
mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
  }),
}));
mock.module("../src/lib/server-transport", () => ({
  serverSend: async (path: string) => answers[path]?.() ?? failure("not_found", 404),
}));
const { collectionInviteOpenForm, collectionInviteResumeForm, openInvitation, waitingOpenInvite } =
  await import("../src/lib/access-forms");

const check = "/api/v1/hubs/invitations/check";
const acceptHub = "/api/v1/hubs/invitations/accept";
const acceptCollection = "/api/v1/collections/invitations/accept";
const token = "t".repeat(43);
const request = () => new Request("http://localhost:3004/forms/invitation-open");
const service = () =>
  new Response(null, { status: 303, headers: { Location: "/invitations/review" } });
/** Where the answer goes; its cookies are kept (or cleared), as a browser would. */
const follow = (response: Response) => {
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response.headers.get("location");
};
const open = async (with_: string) => follow(await openInvitation(request(), with_, service));

afterEach(() => {
  jar.clear();
  answers = {};
});

it("keeps an invitation it couldn't check, and opens it once the API answers", async () => {
  for (const down of [failure("too_many_requests", 429), failure("service_unavailable", 503)]) {
    answers = { [check]: () => down };
    expect(await open(token)).toBe("/invitations/accept/continue?notice=invite-retry");
    expect(await waitingOpenInvite()).toBe(token);
    answers = {
      [check]: () => ({ ok: true, data: { kind: "hub" } }),
      [acceptHub]: () => ({ ok: true, data: { hubId: "x" } }),
    };
    expect(await open((await waitingOpenInvite()) ?? "")).toBe("/home?notice=hub-joined");
    expect(jar.size).toBe(0);
  }
  // Not found is the API's answer: it isn't a hub's, so it is the service's own to look at.
  answers = {};
  expect(await open(token)).toBe("/invitations/review");
});

it("keeps an invitation it couldn't accept, and drops one the API refuses", async () => {
  answers = {
    [check]: () => ({ ok: true, data: { kind: "hub" } }),
    [acceptHub]: () => failure("internal_error", 500),
  };
  expect(await open(token)).toBe("/invitations/accept/continue?notice=invite-retry");
  expect([...jar.keys()]).toEqual(["hub_invite_flow"]);
  answers[acceptHub] = () => failure("not_found", 404);
  expect(await open(token)).toBe("/invitations/accept/continue");
  expect(jar.size).toBe(0);

  answers = { [acceptCollection]: () => failure("too_many_requests", 429) };
  const form = new URLSearchParams({ token });
  expect(follow(await collectionInviteOpenForm(request(), form))).toBe(
    "/c/invite/continue?notice=invite-retry",
  );
  answers[acceptCollection] = () => failure("collection_held", 403);
  expect(follow(await collectionInviteResumeForm(request()))).toBe(
    "/c/invite?notice=invite-unavailable",
  );
  expect(jar.size).toBe(0);
});
