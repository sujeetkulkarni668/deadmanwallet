import { Router } from "express";
import type { ApiDeps } from "./deps.js";
import { asyncHandler, HttpError } from "../middleware/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimit.js";
import { confirmEmailBody, emailBody, preferencesBody } from "../validation/schemas.js";
import { randomToken, sha256Hex } from "../auth/sessions.js";
import { renderVerificationEmail } from "../notifications/verification.js";

const VERIFICATION_TTL_MS = 60 * 60 * 1000;

export function notificationRoutes(d: ApiDeps): Router {
  const r = Router();

  r.get("/preferences", requireAuth, asyncHandler(async (req, res) => {
    const pref = await d.db.notificationPreference.findUnique({ where: { walletId: req.auth!.walletId } });
    res.json({
      email: pref?.email ?? null,
      emailVerified: Boolean(pref?.emailVerifiedAt),
      enableReminders: pref?.enableReminders ?? true,
      enableLifecycle: pref?.enableLifecycle ?? true,
      enableClaims: pref?.enableClaims ?? true,
    });
  }));

  r.put("/preferences", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const body = preferencesBody.parse(req.body);
    const pref = await d.db.notificationPreference.upsert({
      where: { walletId: req.auth!.walletId },
      create: { walletId: req.auth!.walletId, ...body },
      update: body,
    });
    res.json({ enableReminders: pref.enableReminders, enableLifecycle: pref.enableLifecycle, enableClaims: pref.enableClaims });
  }));

  /** Stores the address as UNVERIFIED and e-mails a one-time link. Nothing is sent to it until it is confirmed. */
  r.post("/email", authLimiter, requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const { email } = emailBody.parse(req.body);
    const walletId = req.auth!.walletId;
    const token = randomToken(32);
    await d.db.$transaction([
      d.db.notificationPreference.upsert({
        where: { walletId },
        create: { walletId, email, emailVerifiedAt: null },
        update: { email, emailVerifiedAt: null },
      }),
      d.db.emailVerification.create({
        data: { walletId, email, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS) },
      }),
    ]);
    const mail = renderVerificationEmail(d.env.APP_BASE_URL, token);
    await d.mailer.send(email, mail.subject, mail.text);
    res.json({ ok: true });
  }));

  r.post("/email/confirm", authLimiter, requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const { token } = confirmEmailBody.parse(req.body);
    const row = await d.db.emailVerification.findUnique({ where: { tokenHash: sha256Hex(token) } });
    if (!row || row.walletId !== req.auth!.walletId || row.usedAt || row.expiresAt <= new Date()) {
      throw new HttpError(400, "verification_invalid", "Verification link is invalid or expired");
    }
    const pref = await d.db.notificationPreference.findUnique({ where: { walletId: row.walletId } });
    if (!pref || pref.email !== row.email) throw new HttpError(400, "verification_stale", "The e-mail address changed; request a new link");
    await d.db.$transaction([
      d.db.emailVerification.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      d.db.notificationPreference.update({ where: { walletId: row.walletId }, data: { emailVerifiedAt: new Date() } }),
    ]);
    res.json({ ok: true });
  }));

  r.delete("/email", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    await d.db.notificationPreference.updateMany({ where: { walletId: req.auth!.walletId }, data: { email: null, emailVerifiedAt: null } });
    res.json({ ok: true });
  }));

  return r;
}
