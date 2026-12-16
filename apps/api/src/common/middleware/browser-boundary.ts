import type { NextFunction, Request, Response } from "express";
import { sessionToken } from "../../sessions/sessions";
import type { RequestWithId } from "./request-id";

// A write carrying the session cookie requires the web's own origin.
export function browserBoundary(origin: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    const session = sessionToken(req.headers.cookie) !== null;
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      session &&
      req.headers.origin !== origin
    ) {
      req.resume();
      res.status(403).json({
        error: {
          code: "forbidden",
          message: "Forbidden",
          requestId: (req as RequestWithId).requestId,
          details: {},
        },
      });
      return;
    }
    next();
  };
}
