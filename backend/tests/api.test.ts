import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { createHash } from "node:crypto";
import pino from "pino";
import { createApp } from "../src/app.js";
import type { ApiDeps } from "../src/api/deps.js";
import type { Env } from "../src/config/env.js";

const mockEnv = {
  NODE_ENV: "test",
  PORT: 0,
  ALLOWED_ORIGIN: "http://localhost:5173",
  SIWE_DOMAIN: "localhost",
  CHAIN_ID: 11155111,
  DATABASE_URL: "postgresql://localhost/test",
  RPC_URL: "http://localhost:8545",
  FACTORY_ADDRESSES: ["0x1111111111111111111111111111111111111111"],
  LEGACY_ADDRESS: "0x2222222222222222222222222222222222222222",
  START_BLOCK: 0n,
  CONFIRMATIONS: 2,
  POLL_INTERVAL_MS: 12000,
  LOG_LEVEL: "silent",
  CRON_SECRET: "super-secret-cron-token",
  ENABLE_INDEXER: false,
  ENABLE_SCHEDULER: false,
  IPFS_GATEWAY_URL: "https://gateway.pinata.cloud",
} as unknown as Env;

function createMockDb() {
  const sessionToken = "test-session-token";
  const tokenHash = createHash("sha256").update(sessionToken).digest("hex");
  const csrfToken = "test-csrf-token";
  const future = new Date(Date.now() + 3600_000);

  const vaults = [
    {
      id: "v1",
      chainId: 11155111,
      address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      factoryAddress: mockEnv.FACTORY_ADDRESSES[0]!,
      ownerAddress: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      profile: "DEMO",
      label: "Primary Vault",
      createdBlock: 100n,
      createdTxHash: "0x" + "cc".repeat(32),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
  ];

  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    indexerCheckpoint: {
      findUnique: vi.fn().mockResolvedValue({ name: "main", lastProcessedBlock: 1234n }),
    },
    session: {
      findUnique: vi.fn().mockImplementation(async ({ where }: { where: { tokenHash: string } }) => {
        if (where.tokenHash === tokenHash) {
          return {
            id: "s1",
            tokenHash,
            csrfToken,
            expiresAt: future,
            revokedAt: null,
            wallet: { id: "w1", address: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
          };
        }
        return null;
      }),
    },
    authNonce: {
      create: vi.fn().mockResolvedValue({ nonce: "n1" }),
    },
    vault: {
      findMany: vi.fn().mockResolvedValue(vaults),
      findUnique: vi.fn().mockImplementation(async ({ where }: { where: { chainId_address: { chainId: number; address: string } } }) => {
        return vaults.find((v) => v.chainId === where.chainId_address.chainId && v.address === where.chainId_address.address) ?? null;
      }),
      update: vi.fn().mockImplementation(async ({ data }: { data: { label: string } }) => ({
        ...vaults[0],
        label: data.label,
      })),
    },
    indexedEvent: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };

  return { db, sessionToken, csrfToken };
}

async function startTestServer(db: unknown) {
  const deps: ApiDeps = {
    env: mockEnv,
    db: db as ApiDeps["db"],
    provider: {} as ApiDeps["provider"],
    log: pino({ level: "silent" }),
    mailer: { send: vi.fn() } as unknown as ApiDeps["mailer"],
  };
  const app = createApp(deps);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Unexpected address");
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

describe("Backend HTTP API integration", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
    servers.length = 0;
  });

  it("GET /health and GET /ready return expected status and checkpoint", async () => {
    const { db } = createMockDb();
    const { server, baseUrl } = await startTestServer(db);
    servers.push(server);

    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });

    const ready = await fetch(`${baseUrl}/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: "ready", indexer: { lastProcessedBlock: "1234" } });
  });

  it("rejects unauthenticated access to protected routes and missing CSRF on mutations", async () => {
    const { db, sessionToken, csrfToken } = createMockDb();
    const { server, baseUrl } = await startTestServer(db);
    servers.push(server);

    const unauth = await fetch(`${baseUrl}/vaults/mine`);
    expect(unauth.status).toBe(401);

    const auth = await fetch(`${baseUrl}/vaults/mine`, {
      headers: { cookie: `dmw_session=${sessionToken}` },
    });
    expect(auth.status).toBe(200);
    const body = (await auth.json()) as { vaults: { address: string }[] };
    expect(body.vaults[0]?.address).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");

    // Missing CSRF header -> 403
    const noCsrf = await fetch(`${baseUrl}/vaults/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/label`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: `dmw_session=${sessionToken}`,
      },
      body: JSON.stringify({ label: "New Name" }),
    });
    expect(noCsrf.status).toBe(403);

    // Valid CSRF header -> 200
    const withCsrf = await fetch(`${baseUrl}/vaults/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/label`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: `dmw_session=${sessionToken}`,
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({ label: "Updated Vault" }),
    });
    expect(withCsrf.status).toBe(200);
    expect(((await withCsrf.json()) as { vault: { label: string } }).vault.label).toBe("Updated Vault");
  });

  it("validates address params and returns 400 for malformed addresses", async () => {
    const { db } = createMockDb();
    const { server, baseUrl } = await startTestServer(db);
    servers.push(server);

    const bad = await fetch(`${baseUrl}/vaults/not-an-address`);
    expect(bad.status).toBe(400);
  });

  it("protects /cron/tick with CRON_SECRET and executes bounded tick when authorized", async () => {
    const { db } = createMockDb();
    const { server, baseUrl } = await startTestServer(db);
    servers.push(server);

    const unauth = await fetch(`${baseUrl}/cron/tick`, { method: "POST" });
    expect(unauth.status).toBe(401);

    const wrong = await fetch(`${baseUrl}/cron/tick`, {
      method: "POST",
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(wrong.status).toBe(401);

    const ok = await fetch(`${baseUrl}/cron/tick`, {
      method: "POST",
      headers: { authorization: "Bearer super-secret-cron-token" },
    });
    expect(ok.status).toBe(200);
    const json = (await ok.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("validates CID format on /ipfs/ipfs/:cid and enforces auth on /ipfs/api/v0/add", async () => {
    const { db } = createMockDb();
    const { server, baseUrl } = await startTestServer(db);
    servers.push(server);

    const badCid = await fetch(`${baseUrl}/ipfs/ipfs/not-a-valid-cid`);
    expect(badCid.status).toBe(400);

    const unauthAdd = await fetch(`${baseUrl}/ipfs/api/v0/add`, { method: "POST", body: "cipher" });
    expect(unauthAdd.status).toBe(401);
  });
});
