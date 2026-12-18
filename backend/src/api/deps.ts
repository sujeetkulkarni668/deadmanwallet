import type { Provider } from "ethers";
import type { Logger } from "pino";
import type { Db } from "../database/prisma.js";
import type { Env } from "../config/env.js";
import type { Mailer } from "../notifications/email.js";

export interface ApiDeps {
  db: Db;
  env: Env;
  provider: Provider;
  mailer: Mailer;
  log: Logger;
}
