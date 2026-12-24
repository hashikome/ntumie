import { afterEach, expect, it, mock } from "bun:test";
import type { InvitationPreview } from "@ntumie/types";
import { failure } from "../src/lib/http";

// The invitation card's server actions, with the API's answers and the browser's cookies stood in.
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
let session: { email: string } | null = null;
mock.module("../src/lib/session", () => ({ readSession: async () => session }));
const { collectionInviteOpenForm, collectionInviteResumeForm } = await import(
  "../src/lib/access-forms"
);
const { acceptInvitation, openInvitation, waitingInvitation } = await import(
  "../src/lib/invitation-forms"
);

const preview = "/api/v1/invitations/preview";
const acceptHub = "/api/v1/hubs/invitations/accept";
const acceptCollection = "/api/v1/collections/invitations/accept";
const token = "t".repeat(43);
const hub: InvitationPreview = {
  kind: "hub",
  email: "wanjiru@example.org",
  role: "editor",
  invitedBy: "Amina",
  hub: "Kitchen garden notes",
  account: true,
  locksPrivate: false,
};
const request = () => new Request("http://localhost:3004/forms/invitation-open");
/** Where the answer goes; its cookies are kept (or cleared), as a browser would. */
const follow = (response: Response) => {
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response.headers.get("location");
};
const open = async (with_: string) => follow(await openInvitation(request(), with_));
const accept = async (form = new URLSearchParams()) =>
  follow(await acceptInvitation(request(), form));

afterEach(() => {
  jar.clear();
  answers = {};
  session = null;
});

it("keeps an invitation it couldn't read, and shows it once the API answers", async () => {
  for (const down of [failure("too_many_requests", 429), failure("service_unavailable", 503)]) {
    answers = { [preview]: () => down };
    expect(await open(token)).toBe("/invitations/accept/continue?notice=invite-retry");
    expect(await waitingInvitation()).toMatchObject({ token });
    expect((await waitingInvitation())?.preview).toBeUndefined();
    answers = { [preview]: () => ({ ok: true, data: hub }) };
    expect(await open((await waitingInvitation())?.token ?? "")).toBe(
      "/invitations/accept/continue",
    );
    expect((await waitingInvitation())?.preview).toEqual(hub);
    jar.clear();
  }
  // Not found is the API's answer: no open invitation has that token.
  answers = {};
  expect(await open(token)).toBe("/invitations/accept/continue");
  expect(jar.size).toBe(0);
});

it("accepts with the invited address's session, and drops one the API refuses", async () => {
  answers = { [preview]: () => ({ ok: true, data: hub }) };
  await open(token);
  session = { email: hub.email };
  answers[acceptHub] = () => failure("internal_error", 500);
  expect(await accept()).toBe("/invitations/accept/continue?notice=invite-retry");
  expect([...jar.keys()]).toEqual(["invitation_flow"]);
  answers[acceptHub] = () => ({ ok: true, data: { hubId: "x" } });
  expect(await accept()).toBe("/home?notice=hub-joined-editor");
  expect(jar.size).toBe(0);

  await open(token);
  answers[acceptHub] = () => failure("not_found", 404);
  expect(await accept()).toBe("/invitations/accept/continue");
  expect(jar.size).toBe(0);
});

it("asks a new address for both names before anything else", async () => {
  answers = { [preview]: () => ({ ok: true, data: { ...hub, account: false } }) };
  await open(token);
  // The card checks both names first; without them, it's shown again and nothing starts.
  expect(await accept(new URLSearchParams({ givenName: "Wanjiru", familyName: " " }))).toBe(
    "/invitations/accept/continue",
  );
  expect([...jar.keys()]).toEqual(["invitation_flow"]);
});

it("keeps a collection's invitation it couldn't accept, and drops one the API refuses", async () => {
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
