/** The Audit log's When choices (prototype manage.js RANGES): presets count today as a day. */
export const auditRanges = [
  ["all", "All time"],
  ["today", "Today"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["custom", "Custom…"],
] as const;
export type AuditRange = (typeof auditRanges)[number][0];
