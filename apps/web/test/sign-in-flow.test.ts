import { expect, it } from "bun:test";
import { openSignInFlow, sealSignInFlow } from "../src/lib/sign-in-flow";

const now = 1800000000000,
  secret = "test-flow-secret";
const flow = {
  intent: "sign-in" as const,
  email: "reader@example.com",
  returnTo: "/home",
  purpose: "sign-in" as const,
  issued: now - 45000,
};

it("opens its own sealed flow while auth's flow lasts, and nothing else", () => {
  const sealed = sealSignInFlow(flow, secret);
  expect(openSignInFlow(sealed, secret, now)).toEqual(flow);
  // Fifteen minutes, as auth's flow; a waiting first link keeps it thirty.
  expect(openSignInFlow(sealed, secret, flow.issued + 900_001)).toBeNull();
  const start = {
    ...flow,
    returnTo: "/start/7d1ac0a8-6a4f-4f63-9d2b-3a1f6b1c2d3e",
    purpose: "first-link" as const,
  };
  expect(openSignInFlow(sealSignInFlow(start, secret), secret, flow.issued + 1_200_000)).toEqual(
    start,
  );
  expect(openSignInFlow(sealed, "wrong-key", now)).toBeNull();
  expect(
    openSignInFlow(sealSignInFlow({ ...flow, issued: now + 1 }, secret), secret, now),
  ).toBeNull();
  expect(
    openSignInFlow(sealSignInFlow({ ...flow, purpose: "confirm" }, secret), secret, now),
  ).toBeNull();
  expect(
    openSignInFlow(sealSignInFlow({ ...flow, intent: "other" }, secret), secret, now),
  ).toBeNull();
});

it("keeps where it leads on this site", () => {
  const away = sealSignInFlow({ ...flow, returnTo: "https://evil.test/" }, secret);
  expect(openSignInFlow(away, secret, now)?.returnTo.startsWith("/")).toBe(true);
});
