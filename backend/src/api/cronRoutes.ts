import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { ApiDeps } from "./deps.js";
import { Indexer } from "../indexer/indexer.js";
import { NotificationService } from "../notifications/service.js";
import { asyncHandler, HttpError } from "../middleware/errors.js";

function verifyBearer(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const token = header.slice(7);
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Serverless scheduled-processing endpoint (called by Supabase pg_cron or Vercel Cron).
 * Runs one bounded indexer pass and reconciles/delivers due notifications without a persistent worker loop.
 */
export function cronRoutes(d: ApiDeps): Router {
  const r = Router();

  const runTick = asyncHandler(async (req, res) => {
    if (!verifyBearer(req.headers.authorization, d.env.CRON_SECRET)) {
      throw new HttpError(401, "unauthorized", "Invalid or missing CRON_SECRET");
    }

    const startedAt = Date.now();
    let indexedToBlock: string | null = null;

    if (d.env.ENABLE_INDEXER && d.env.FACTORY_ADDRESSES.length > 0) {
      const indexer = new Indexer(
        d.db,
        d.provider,
        {
          chainId: d.env.CHAIN_ID,
          factories: d.env.FACTORY_ADDRESSES,
          registries: d.env.LEGACY_REGISTRY_ADDRESSES,
          startBlock: d.env.START_BLOCK,
          confirmations: d.env.CONFIRMATIONS,
          batchSize: d.env.INDEXER_BATCH_SIZE,
          maxReorgDepth: d.env.MAX_REORG_DEPTH,
          maxBatches: 15,
        },
        d.log,
      );
      await indexer.tick();
      const cp = await d.db.indexerCheckpoint.findUnique({ where: { name: "main" } });
      indexedToBlock = cp ? cp.lastProcessedBlock.toString() : null;
    }

    let reconcileStats = { vaults: 0, queued: 0, delivered: 0 };
    if (d.env.ENABLE_SCHEDULER) {
      const deliveredIds: string[] = [];
      const notifications = new NotificationService(
        d.db,
        d.provider,
        d.env,
        d.mailer,
        async (logId) => {
          deliveredIds.push(logId);
        },
        d.log,
      );
      const rec = await notifications.reconcile();
      const pending = await d.db.notificationLog.findMany({
        where: { status: "QUEUED", attempts: { lt: 5 } },
        take: 25,
        orderBy: { createdAt: "asc" },
      });
      const ids = [...new Set([...deliveredIds, ...pending.map((p) => p.id)])];
      let delivered = 0;
      for (const id of ids) {
        try {
          await notifications.deliver(id);
          delivered++;
        } catch (err) {
          d.log.warn({ err, logId: id }, "notification delivery failed; will retry on next cron tick");
        }
      }
      reconcileStats = { vaults: rec.vaults, queued: rec.queued, delivered };
    }

    res.json({
      ok: true,
      durationMs: Date.now() - startedAt,
      indexedToBlock,
      notifications: reconcileStats,
    });
  });

  r.post("/tick", runTick);
  r.get("/tick", runTick);
  return r;
}
