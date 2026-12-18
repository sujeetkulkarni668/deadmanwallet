import { z } from "zod";
import { getAddress, isAddress } from "ethers";

/** Comma-separated list of addresses, normalised to lowercase. Empty is allowed. */
const addressList = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    const items = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const out: string[] = [];
    for (const item of items) {
      if (!isAddress(item)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `not a valid address: ${item}` });
        return z.NEVER;
      }
      out.push(getAddress(item).toLowerCase());
    }
    return out;
  });

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

const flag = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => (v ?? "true") === "true");

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().min(1),
    /** The one browser origin allowed to call the API with credentials. */
    ALLOWED_ORIGIN: z.string().url(),
    /** Must equal the `domain` the frontend puts in the SIWE message (host[:port]). */
    SIWE_DOMAIN: z.string().min(1),
    CHAIN_ID: z.coerce.number().int().positive(),
    RPC_URL: z.string().url(),
    FACTORY_ADDRESSES: addressList,
    /** Same order and length as FACTORY_ADDRESSES (one legacy registry per factory), or empty to disable legacy. */
    LEGACY_REGISTRY_ADDRESSES: addressList,
    START_BLOCK: z.coerce.number().int().min(0).default(0),
    CONFIRMATIONS: z.coerce.number().int().min(0).default(2),
    INDEXER_BATCH_SIZE: z.coerce.number().int().min(1).max(10_000).default(2_000),
    INDEXER_POLL_MS: z.coerce.number().int().min(1_000).default(12_000),
    MAX_REORG_DEPTH: z.coerce.number().int().min(1).default(64),
    ENABLE_INDEXER: flag,
    ENABLE_SCHEDULER: flag,
    /** Public URL of the frontend, used in e-mail links. */
    APP_BASE_URL: z.string().url(),
    SMTP_HOST: optionalString,
    SMTP_PORT: z.coerce.number().int().optional(),
    SMTP_USER: optionalString,
    SMTP_PASS: optionalString,
    EMAIL_FROM: z.string().default("DeadMan's Wallet <no-reply@localhost>"),
    /**
     * Optional gas-only relayer key. It may only ever call the permissionless `advance()`. Use a dedicated key
     * funded with a small amount of gas money, never a key that holds assets or owns a vault.
     */
    RELAYER_PRIVATE_KEY: optionalString,
    RELAYER_MAX_FEE_GWEI: z.coerce.number().positive().default(50),
    CRON_SECRET: optionalString,
    PINATA_JWT: optionalString,
    IPFS_API_URL: optionalString,
    IPFS_GATEWAY_URL: z.string().url().default("https://gateway.pinata.cloud"),
  })
  .superRefine((v, ctx) => {
    if (v.LEGACY_REGISTRY_ADDRESSES.length !== 0 && v.LEGACY_REGISTRY_ADDRESSES.length !== v.FACTORY_ADDRESSES.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["LEGACY_REGISTRY_ADDRESSES"],
        message: "must be empty or have exactly as many entries as FACTORY_ADDRESSES, in the same order",
      });
    }
    if (v.RELAYER_PRIVATE_KEY !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(v.RELAYER_PRIVATE_KEY)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["RELAYER_PRIVATE_KEY"], message: "must be a 0x-prefixed 32-byte hex key" });
    }
    if (v.SMTP_HOST !== undefined && v.SMTP_PORT === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["SMTP_PORT"], message: "required when SMTP_HOST is set" });
    }
  });

export type Env = z.infer<typeof schema>;

/** Parses and validates the environment. Throws one readable error listing every problem. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return parsed.data;
}

/** Factory address paired with its legacy registry (if any). */
export function factoryPairs(env: Env): { factory: string; registry: string | undefined }[] {
  return env.FACTORY_ADDRESSES.map((factory, i) => ({ factory, registry: env.LEGACY_REGISTRY_ADDRESSES[i] }));
}
