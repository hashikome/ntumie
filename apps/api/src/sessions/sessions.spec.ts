import { expect, it } from "bun:test";
import { cookieValue } from "@ntumie/config/cookies";

it("reads a cookie only under the name the API sets", () => {
  const tossed = "session=attacker; __Host-session=mine";
  // Over HTTPS only `__Host-session` counts: a plain `session` may come from another subdomain.
  expect(cookieValue(tossed, "session", true)).toBe("mine");
  expect(cookieValue("session=attacker", "session", true)).toBeNull();
  // Local HTTP development has no prefix to set, so it reads the plain name.
  expect(cookieValue(tossed, "session", false)).toBe("attacker");
  expect(cookieValue("__Host-session=mine", "session", false)).toBeNull();
  expect(cookieValue("__Host-session=", "session", true)).toBeNull();
});
