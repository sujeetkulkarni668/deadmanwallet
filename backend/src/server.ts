import { existsSync } from "node:fs";
import { pino } from "pino";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
import { loadEnv, factoryPairs } from "./config/env.js";
import { createPrisma } from "./database/prisma.js";
import { assertChain, createProvider } from "./chain/provider.js";
import { createApp } from "./app.js";
import { createMailer } from "./notifications/email.js";
import { NotificationService } from "./notifications/service.js";
import { Indexer } from "./indexer/indexer.js";
import { Relayer } from "./scheduler/relayer.js";
import { startScheduler, type Scheduler } from "./scheduler/scheduler.js";

async function main() {
  const env = loadEnv();
  const log = pino({ level: process.env.LOG_LEVEL ?? "info", redact: ["*.RELAYER_PRIVATE_KEY", "*.SMTP_PASS"] });
  const db = createPrisma();
  const provider = createProvider(env.RPC_URL, env.CHAIN_ID);
  await assertChain(provider, env.CHAIN_ID);
  const mailer = createMailer(env, log);

  const app = createApp({ db, env, provider, mailer, log });
  const server = app.listen(env.PORT, () => log.info({ port: env.PORT }, "API listening"));

  const abort = new AbortController();
  let indexerDone: Promise<void> = Promise.resolve();
  if (env.ENABLE_INDEXER) {
    if (env.FACTORY_ADDRESSES.length === 0) log.warn("ENABLE_INDEXER is true but FACTORY_ADDRESSES is empty; nothing will be indexed");
    const indexer = new Indexer(db, provider, {
      chainId: env.CHAIN_ID,
      factories: env.FACTORY_ADDRESSES,
      registries: env.LEGACY_REGISTRY_ADDRESSES,
      startBlock: env.START_BLOCK,
      confirmations: env.CONFIRMATIONS,
      batchSize: env.INDEXER_BATCH_SIZE,
      maxReorgDepth: env.MAX_REORG_DEPTH,
    }, log);
    indexerDone = indexer.run(abort.signal, env.INDEXER_POLL_MS);
  }

  let scheduler: Scheduler | undefined;
  if (env.ENABLE_SCHEDULER) {
    const relayer = env.RELAYER_PRIVATE_KEY ? new Relayer(env.RELAYER_PRIVATE_KEY, provider, env.RELAYER_MAX_FEE_GWEI, log) : undefined;
    if (relayer) log.info({ relayer: relayer.address }, "relayer enabled: it can only call advance()");
    scheduler = await startScheduler({
      env, db, log, relayer,
      notifications: (enqueue) => new NotificationService(db, provider, env, mailer, enqueue, log),
    });
  }
  void factoryPairs;

  const shutdown = async (signal: string) => {
    log.info({ signal }, "shutting down");
    abort.abort();
    server.close();
    await scheduler?.stop();
    await indexerDone;
    await db.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
