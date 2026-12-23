import { expect, it } from "bun:test";
import { authenticationAuditActions } from "@ntumie/types";
import { auditActionLabel, auditFactRows } from "../src/lib/audit-presentation";

it("names each completed sign-in method", () => {
  for (const [method, label] of [
    ["email", "Signed in with email"],
    ["google", "Signed in with Google"],
    ["passkey", "Signed in with a passkey"],
    ["totp", "Signed in with the authenticator"],
    ["recovery", "Signed in with a recovery code"],
  ] as const) {
    const action = `security.sign_in.${method}` as const;
    expect(authenticationAuditActions).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  }
  expect(auditActionLabel("code.verify")).toBe("Entered a sign-in code");
});

it("says what an export or an import held, from its counts", () => {
  expect(
    auditFactRows("collections.export", {
      format: "bookmarks",
      scope: "all",
      delivery: "prepared",
      collections: 5,
      referenced: 0,
      links: 1240,
    }),
  ).toEqual([
    ["Collections", "All collections (5)"],
    ["Referenced collections", "Not included"],
    ["Links", "1,240 links"],
    ["Format", "Browser bookmarks"],
    ["Delivered", "Prepared, and a link emailed; it works for 7 days"],
  ]);
  expect(
    auditFactRows("collections.export", {
      format: "csv",
      scope: "chosen",
      delivery: "download",
      collections: 1,
      referenced: 2,
      links: 1,
    }).map(([, value]) => value),
  ).toEqual(["1 collection", "2 included", "1 link", "CSV", "Downloaded at once"]);
  expect(
    auditFactRows("import.complete", {
      source: "csv",
      links: 12,
      collections: 3,
      madeCollections: 1,
      madeSections: 2,
      attention: 1,
    }),
  ).toEqual([
    ["From", "CSV file"],
    ["Added", "12 links into 3 collections"],
    ["Made new", "1 collection, 2 sections"],
    ["Still needing attention", "1 link"],
  ]);
  expect(
    auditFactRows("import.complete", {
      source: "bookmarks",
      links: 0,
      collections: 0,
      madeCollections: 0,
      madeSections: 0,
      attention: 4,
    }).map(([, value]) => value),
  ).toEqual(["Browser bookmarks", "Nothing", "Nothing", "4 links"]);
  expect(
    auditFactRows("import.undo", { links: 12, removedCollections: 1, keptCollections: 2 }),
  ).toEqual([
    ["Removed", "12 links taken back out of their collections"],
    ["Collections it made", "1 removed, 2 kept"],
  ]);
  expect(auditFactRows("collection.published", { links: 1 })).toEqual([]);
});
