import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import type { ApiDeps } from "./api/deps.js";
import { authRoutes } from "./api/authRoutes.js";
import { vaultRoutes } from "./api/vaultRoutes.js";
import { notificationRoutes } from "./api/notificationRoutes.js";
import { legacyRoutes } from "./api/legacyRoutes.js";
import { healthRoutes } from "./api/health.js";
import { cronRoutes } from "./api/cronRoutes.js";
import { ipfsRoutes } from "./api/ipfsRoutes.js";
import { loadSession } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { globalLimiter } from "./middleware/rateLimit.js";

export function createApp(d: ApiDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(pinoHttp({ logger: d.log, redact: ["req.headers.cookie", "req.headers.authorization", 'res.headers["set-cookie"]'] }));
  app.use(helmet());
  app.use(cors({
    origin: d.env.ALLOWED_ORIGIN,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["content-type", "x-csrf-token"],
  }));
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());
  app.use(globalLimiter);
  app.use(loadSession(d.db));

  app.use(healthRoutes(d));
  app.use("/auth", authRoutes(d));
  app.use("/vaults", vaultRoutes(d));
  app.use("/notifications", notificationRoutes(d));
  app.use("/legacy", legacyRoutes(d));
  app.use("/cron", cronRoutes(d));
  app.use("/ipfs", ipfsRoutes(d));

  app.use(notFound);
  app.use(errorHandler(d.log));
  return app;
}
