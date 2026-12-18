import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "../database/prisma.js";

export const SESSION_COOKIE = "dmw_session";
export const CSRF_COOKIE = "dmw_csrf";
export const CSRF_HEADER = "x-csrf-token";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const NONCE_TTL_MS = 10 * 60 * 1000;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Constant-time string comparison. Returns false for different lengths without leaking where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export interface AuthContext {
  sessionId: string;
  walletId: string;
  address: string;
  csrfToken: string;
}

export async function createSession(db: Db, walletId: string, now = new Date()) {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.session.create({ data: { tokenHash: sha256Hex(token), csrfToken, walletId, expiresAt } });
  return { token, csrfToken, expiresAt };
}

/** Looks up a live (unexpired, unrevoked) session by its raw cookie token. */
export async function findSession(db: Db, token: string, now = new Date()): Promise<AuthContext | null> {
  if (!token || token.length > 256) return null;
  const row = await db.session.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { wallet: true } });
  if (!row || row.revokedAt || row.expiresAt <= now) return null;
  return { sessionId: row.id, walletId: row.walletId, address: row.wallet.address, csrfToken: row.csrfToken };
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Creates a nonce row that can be consumed exactly once within its lifetime. */
export async function issueNonce(db: Db, nonce: string, now = new Date()): Promise<void> {
  await db.authNonce.create({ data: { nonce, expiresAt: new Date(now.getTime() + NONCE_TTL_MS) } });
}

/** Atomically consumes a nonce. Returns false if it is unknown, already used or expired. */
export async function consumeNonce(db: Db, nonce: string, now = new Date()): Promise<boolean> {
  const res = await db.authNonce.updateMany({
    where: { nonce, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return res.count === 1;
}
