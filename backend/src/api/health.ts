import { Router } from "express";
import type { ApiDeps } from "./deps.js";

export function healthRoutes(d: ApiDeps): Router {
  const r = Router();

  /** Liveness: the process is up. */
  r.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  /** Readiness: the database answers, and how far the indexer has got. */
  r.get("/ready", async (_req, res) => {
    try {
      await d.db.$queryRaw`SELECT 1`;
      const cp = await d.db.indexerCheckpoint.findUnique({ where: { name: "main" } });
      res.json({ status: "ready", indexer: { lastProcessedBlock: cp ? cp.lastProcessedBlock.toString() : null } });
    } catch (err) {
      d.log.error({ err }, "readiness check failed");
      res.status(503).json({ status: "unavailable" });
    }
  });

  return r;
}
