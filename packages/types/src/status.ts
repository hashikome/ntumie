// Dependency readiness in the camelCase API wire contract.
export type DependencyStatus = Record<"postgres" | "redisQueue", "ready" | "unavailable">;
export type SystemStatus = "ready" | "degraded" | "unavailable";
export interface Readiness {
  status: SystemStatus;
  dependencies: DependencyStatus;
  /** Whether Ntumie has its admin; while it doesn't, `adminHint` says how to make one. */
  admin: "present" | "missing";
  adminHint?: string;
}
export interface Health {
  status: "ok";
}
