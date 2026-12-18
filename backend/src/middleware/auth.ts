import type { RequestHandler } from "express";
import type { Db } from "../database/prisma.js";
import { CSRF_HEADER, SESSION_COOKIE, findSession, safeEqual } from "../auth/sessions.js";
import { HttpError } from "./errors.js";

/** Loads the session (if any) from the HttpOnly cookie. Never trusts an address supplied by the client. */
export function loadSession(db: Db): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
      if (token) {
        const ctx = await findSession(db, token);
        if (ctx) req.auth = ctx;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new HttpError(401, "unauthenticated", "Sign in with your wallet first"));
  next();
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Double-submit CSRF check for state-changing requests made with the session cookie. The header must equal the
 * token stored server-side for this session. Combined with SameSite=Strict cookies and a single allowed origin.
 */
export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const header = req.get(CSRF_HEADER);
  if (!req.auth || !header || !safeEqual(header, req.auth.csrfToken)) {
    return next(new HttpError(403, "csrf", "Missing or invalid CSRF token"));
  }
  next();
};
