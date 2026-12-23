import {
  type AuditAction,
  type AuditEffect,
  type AuditFacts,
  importSourceKinds,
} from "@ntumie/types";
import { isUUID } from "class-validator";
import type { Prisma } from "../generated/prisma/client";
import { HUB_EXPORT_FORMATS } from "../modules/exports/export-document";

export interface AuditInput {
  hubId: string;
  actorUserId: string;
  collectionId?: string;
  targetUserId?: string;
  resourceId?: string;
  action: AuditAction;
  role?: "viewer" | "contributor" | "manager" | "editor";
  effect?: AuditEffect;
  facts?: AuditFacts;
}

// Each action's facts, every key required: a fixed choice, or a count.
const count = "count";
type FactRules = Partial<Record<keyof AuditFacts, readonly string[] | typeof count>>;
const factsOf: Partial<Record<AuditAction, FactRules>> = {
  "collections.export": {
    format: HUB_EXPORT_FORMATS,
    scope: ["all", "chosen"],
    delivery: ["download", "prepared"],
    collections: count,
    referenced: count,
    links: count,
  },
  "import.complete": {
    source: importSourceKinds,
    links: count,
    collections: count,
    madeCollections: count,
    madeSections: count,
    attention: count,
  },
  "import.undo": { links: count, removedCollections: count, keptCollections: count },
};

function checkFacts(action: AuditAction, facts: AuditFacts) {
  const rules = factsOf[action];
  const keys = Object.keys(facts) as (keyof AuditFacts)[];
  if (
    !rules ||
    keys.length !== Object.keys(rules).length ||
    !keys.every((key) => {
      const rule = rules[key];
      const value = facts[key];
      return rule === count
        ? Number.isInteger(value) && (value as number) >= 0
        : Array.isArray(rule) && rule.includes(value as string);
    })
  )
    throw new Error("Invalid audit facts");
}

// Called only inside the same transaction as the protected mutation. There is
// no free-form payload: names, emails, tokens and authored content stay out.
export function recordAudit(tx: Prisma.TransactionClient, input: AuditInput) {
  const { effect, facts, ...event } = input;
  if (facts) checkFacts(input.action, facts);
  if (effect) {
    const allowed: Partial<Record<AuditAction, readonly string[]>> = {
      "collection.published": ["published", "unpublished"],
      "collection.unpublished": ["published", "unpublished"],
      "collection.visibility_changed": ["public", "link", "private"],
      "link.enabled": ["enabled", "disabled"],
      "link.disabled": ["enabled", "disabled"],
      "link.rotated": ["enabled", "disabled"],
      "share.granted": ["none", "direct_viewer", "direct_contributor"],
      "share.revoked": ["none", "direct_viewer", "direct_contributor"],
      "hub.member_role_changed": ["manager", "editor"],
      "hub.block": ["subscribed", "not_subscribed", "blocked"],
      "hub.unblock": ["blocked", "not_blocked"],
    };
    const states = input.action.startsWith("collection.transferred_")
      ? null
      : allowed[input.action];
    if (
      !["success", "no_change"].includes(effect.outcome) ||
      ![effect.beforeState, effect.afterState].every((state) =>
        states === null ? isUUID(state) : states?.includes(state),
      )
    )
      throw new Error("Invalid bounded audit effect");
  }
  return tx.auditLog.create({
    data: { ...event, ...effect, ...(facts ? { facts: { ...facts } } : {}) },
  });
}
