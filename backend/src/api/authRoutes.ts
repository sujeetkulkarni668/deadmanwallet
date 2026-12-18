import { Router, type Response } from "express";
import { generateNonce } from "siwe";
import type { ApiDeps } from "./deps.js";
import { asyncHandler, HttpError } from "../middleware/errors.js";
import { authLimiter } from "../middleware/rateLimit.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { verifyBody } from "../validation/schemas.js";
import { SiweRejected, verifySiweMessage, type SiweRules } from "../auth/siwe.js";
import { CSRF_COOKIE, SESSION_COOKIE, SESSION_TTL_MS, consumeNonce, createSession, issueNonce, revokeSession } from "../auth/sessions.js";

export function siweRules(d: ApiDeps): SiweRules {
  return {
    domain: d.env.SIWE_DOMAIN,
    chainId: d.env.CHAIN_ID,
    origin: new URL(d.env.ALLOWED_ORIGIN).origin,
    maxLifetimeMs: 60 * 60 * 1000,
    clockSkewMs: 5 * 60 * 1000,
  };
}

function setCookies(res: Response, secure: boolean, token: string, csrf: string) {
  const base = { sameSite: (secure ? "none" : "lax") as "none" | "lax", secure, path: "/", maxAge: SESSION_TTL_MS };
  res.cookie(SESSION_COOKIE, token, { ...base, httpOnly: true });
  res.cookie(CSRF_COOKIE, csrf, { ...base, httpOnly: false }); // readable by the app, which echoes it in a header
}

export function authRoutes(d: ApiDeps): Router {
  const r = Router();
  const secure = d.env.NODE_ENV === "production";

  r.post("/nonce", authLimiter, asyncHandler(async (_req, res) => {
    const nonce = generateNonce();
    await issueNonce(d.db, nonce);
    res.json({ nonce });
  }));

  r.post("/verify", authLimiter, asyncHandler(async (req, res) => {
    const body = verifyBody.parse(req.body);
    let signer: { address: string; nonce: string };
    try {
      signer = await verifySiweMessage(body.message, body.signature, siweRules(d), d.provider);
    } catch (err) {
      if (err instanceof SiweRejected) {
        d.log.info({ reason: err.reason }, "sign-in rejected");
        throw new HttpError(401, "siwe_rejected", "Sign-in message was rejected");
      }
      throw err;
    }
    // Consume the nonce only after the signature is valid; the update is atomic so a replay cannot win twice.
    if (!(await consumeNonce(d.db, signer.nonce))) throw new HttpError(401, "nonce_invalid", "Nonce is unknown, already used, or expired");

    const wallet = await d.db.walletIdentity.upsert({
      where: { address: signer.address },
      create: { address: signer.address },
      update: { lastSeenAt: new Date() },
    });
    const session = await createSession(d.db, wallet.id);
    setCookies(res, secure, session.token, session.csrfToken);
    res.json({ address: wallet.address, csrfToken: session.csrfToken, expiresAt: session.expiresAt.toISOString() });
  }));

  r.get("/me", asyncHandler(async (req, res) => {
    if (!req.auth) throw new HttpError(401, "unauthenticated", "Not signed in");
    res.json({ address: req.auth.address, csrfToken: req.auth.csrfToken });
  }));

  r.post("/logout", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    await revokeSession(d.db, req.auth!.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.clearCookie(CSRF_COOKIE, { path: "/" });
    res.json({ ok: true });
  }));

  return r;
}
