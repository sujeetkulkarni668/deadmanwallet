import { PgBoss } from "pg-boss";
import type { Logger } from "pino";
import type { Db } from "../database/prisma.js";
import type { Env } from "../config/env.js";
import type { NotificationService } from "../notifications/service.js";
import type { Relayer } from "./relayer.js";

/** The slice of the pg-boss API used here. Kept loose on purpose because the library's typings differ by major version. */
interface BossLike {
  start(): Promise<unknown>;
  stop(): Promise<unknown>;
  createQueue?(name: string): Promise<unknown>;
  send(name: string, data: object, options?: object): Promise<unknown>;
  work(name: string, handler: (jobs: unknown) => Promise<void>): Promise<unknown>;
  schedule(name: string, cron: string, data?: object): Promise<unknown>;
  on?(event: string, handler: (err: unknown) => void): void;
}

export interface SchedulerDeps {
  env: Env;
  db: Db;
  notifications: (enqueue: (logId: string) => Promise<void>) => NotificationService;
  relayer: Relayer | undefined;
  log: Logger;
}

export interface Scheduler {
  stop(): Promise<void>;
}

const asArray = (jobs: unknown): { data?: { logId?: string } }[] => (Array.isArray(jobs) ? jobs : [jobs]) as { data?: { logId?: string } }[];

/**
 * Background jobs on PostgreSQL (pg-boss): a once-a-minute reconcile that queues due notifications (and, if a relayer
 * is configured, advances recorded stages), and a worker that delivers each queued notification with retries.
 * Duplicate prevention: the database unique key on NotificationLog plus a pg-boss singleton key per notification.
 */
export async function startScheduler(deps: SchedulerDeps): Promise<Scheduler> {
  const { env, db, log } = deps;
  const boss = new (PgBoss as unknown as new (conn: string) => BossLike)(env.DATABASE_URL);
  boss.on?.("error", (err) => log.error({ err }, "pg-boss error"));
  await boss.start();
  if (boss.createQueue) {
    await boss.createQueue("notify");
    await boss.createQueue("reconcile");
  }

  const enqueue = async (logId: string): Promise<void> => {
    await boss.send("notify", { logId }, { singletonKey: logId, retryLimit: 5, retryDelay: 60, retryBackoff: true });
  };
  const notifications = deps.notifications(enqueue);

  await boss.work("notify", async (jobs) => {
    for (const job of asArray(jobs)) {
      const id = job.data?.logId;
      if (id) await notifications.deliver(id); // throws on failure, so pg-boss retries
    }
  });

  let running = false;
  await boss.work("reconcile", async () => {
    if (running) return;
    running = true;
    try {
      const result = await notifications.reconcile();
      if (deps.relayer) {
        const vaults = await db.vault.findMany({ where: { chainId: env.CHAIN_ID, profile: { in: ["PRODUCTION", "DEMO"] } }, select: { address: true } });
        for (const v of vaults) {
          try {
            await deps.relayer.advanceIfNeeded(v.address);
          } catch (err) {
            log.warn({ err, vault: v.address }, "relayer advance failed");
          }
        }
      }
      log.debug(result, "reconcile finished");
    } finally {
      running = false;
    }
  });
  await boss.schedule("reconcile", "* * * * *", {});

  return { stop: async () => void (await boss.stop()) };
}
