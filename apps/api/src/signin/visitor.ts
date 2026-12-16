import type { Request } from "express";
import { verifiedWebReadSource } from "../common/middleware/web-read-source";
import { readSecret } from "../config/secret";
import type { Visitor } from "./client";

/** The visitor the web's server saw (its signed form source), for auth's per-visitor limits. */
export function visitorOf(request: Request): Visitor {
  const ip =
    verifiedWebReadSource(
      request.get("x-web-form-source"),
      readSecret("WEB_SOURCE_SECRET"),
      Date.now(),
      "form",
    ) ??
    request.ip ??
    request.socket.remoteAddress ??
    "unknown";
  return {
    ip,
    agent: (request.get("x-visitor-agent") ?? request.get("user-agent") ?? "").slice(0, 512),
  };
}
