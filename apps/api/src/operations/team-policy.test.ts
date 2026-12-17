import { describe, expect, it } from "bun:test";
import { availableAccountActions, mayActOn } from "./account-actions";
import { holds, outranks } from "./team-policy";

describe("the team's roles", () => {
  it("gives each role its pages", () => {
    expect(["admin", "manager", "moderator"].map((r) => holds(r as never, "content"))).toEqual([
      true,
      true,
      true,
    ]);
    expect(holds("moderator", "accounts")).toBe(false);
    expect(holds("manager", "accounts")).toBe(true);
    expect(holds("manager", "admin")).toBe(false);
    expect(holds("admin", "admin")).toBe(true);
    expect(holds(null, "content")).toBe(false);
  });

  it("acts only below its own role", () => {
    expect(outranks("admin", "manager")).toBe(true);
    expect(outranks("manager", "moderator")).toBe(true);
    expect(outranks("manager", "manager")).toBe(false);
    expect(outranks("manager", "admin")).toBe(false);
    expect(outranks("moderator", null)).toBe(true);
    expect(outranks(null, null)).toBe(false);
  });
});

describe("account actions", () => {
  const person = { id: "p", state: "active" as const, sessions: 1, teamRole: null };
  const as = (role: "admin" | "manager" | "moderator", userId = "actor") => ({ userId, role });

  it("lets managers sign out and suspend, and only the admin deactivate", () => {
    expect(availableAccountActions(person, as("manager"))).toEqual([
      "sessions.revoke",
      "account.suspend",
    ]);
    expect(availableAccountActions(person, as("admin"))).toEqual([
      "sessions.revoke",
      "account.suspend",
      "account.deactivate",
    ]);
    expect(availableAccountActions(person, as("moderator"))).toEqual([]);
  });

  it("offers Sign out only to someone signed in", () => {
    expect(availableAccountActions({ ...person, sessions: 0 }, as("manager"))).toEqual([
      "account.suspend",
    ]);
  });

  it("never reaches someone at or above the actor's role", () => {
    expect(availableAccountActions({ ...person, teamRole: "manager" }, as("manager"))).toEqual([]);
    expect(availableAccountActions({ ...person, teamRole: "admin" }, as("admin"))).toEqual([]);
    expect(availableAccountActions({ ...person, teamRole: "moderator" }, as("manager"))).toContain(
      "account.suspend",
    );
  });

  it("never acts on the actor's own account", () => {
    expect(availableAccountActions({ ...person, id: "actor" }, as("admin"))).toEqual([]);
    expect(mayActOn(as("admin"), { id: "actor", teamRole: "admin" }, "sessions.revoke")).toBe(
      false,
    );
  });

  it("lifts a suspension for managers; only the admin reactivates; nobody acts on someone leaving", () => {
    expect(
      availableAccountActions({ ...person, state: "suspended", sessions: 0 }, as("manager")),
    ).toEqual(["account.unsuspend"]);
    expect(
      availableAccountActions({ ...person, state: "deactivated", sessions: 0 }, as("manager")),
    ).toEqual([]);
    expect(
      availableAccountActions({ ...person, state: "deactivated", sessions: 0 }, as("admin")),
    ).toEqual(["account.reactivate"]);
    expect(
      availableAccountActions({ ...person, state: "leaving", sessions: 0 }, as("admin")),
    ).toEqual([]);
  });
});
