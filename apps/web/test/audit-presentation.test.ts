import { expect, it } from "bun:test";
import { authenticationAuditActions } from "@ntumie/types";
import { auditActionLabel } from "../src/lib/audit-presentation";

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
