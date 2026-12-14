import { auditActionLabels, auditStateLabels } from "@ntumie/types";

export const auditActionLabel = (action: string) =>
  auditActionLabels[action as keyof typeof auditActionLabels] ?? action;

export const auditState = (state: string) => auditStateLabels[state] ?? state;
