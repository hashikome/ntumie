import { describe, expect, it } from "bun:test";
import { listFilters } from "../src/lib/list-filters";

describe("listFilters", () => {
  const selects = { role: ["owner", "manager", "editor"], status: ["active", "invited"] };
  it("keeps a select's value only when it is one of its choices", () => {
    expect(listFilters({ q: "ami", role: "manager", status: "invited" }, selects)).toEqual({
      q: "ami",
      role: "manager",
      status: "invited",
    });
    expect(listFilters({ role: "admin", status: "gone" }, selects)).toEqual({
      q: "",
      role: "",
      status: "",
    });
  });
  it("reads the search up to 200 characters", () => {
    expect(listFilters({ q: "w".repeat(201) }, selects).q).toBe("");
  });
});
