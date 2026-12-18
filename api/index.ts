import type { IncomingMessage, ServerResponse } from "node:http";
import { pino } from "pino";
import { loadEnv } from "../backend/dist/src/config/env.js";
import { createPrisma } from "../backend/dist/src/database/prisma.js";
import { createProvider } from "../backend/dist/src/chain/provider.js";
import { createMailer } from "../backend/dist/src/notifications/email.js";
import { createApp } from "../backend/dist/src/app.js";

let cachedHandler: ((req: IncomingMessage, res: ServerResponse) => void) | null = null;

function getHandler() {
  if (cachedHandler) return cachedHandler;
  const env = loadEnv();
  const log = pino({ level: process.env.LOG_LEVEL ?? "info", redact: ["*.RELAYER_PRIVATE_KEY", "*.SMTP_PASS", "*.PINATA_JWT"] });
  const db = createPrisma();
  const provider = createProvider(env.RPC_URL, env.CHAIN_ID);
  const mailer = createMailer(env, log);
  const app = createApp({ db, env, provider, mailer, log });

  cachedHandler = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url && req.url.startsWith("/api")) {
      req.url = req.url.slice(4) || "/";
    }
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  };
  return cachedHandler;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return getHandler()(req, res);
}
