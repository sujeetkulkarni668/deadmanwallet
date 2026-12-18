import { describe, expect, it } from "vitest";
import { factoryPairs, loadEnv } from "../src/config/env.js";

const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  ALLOWED_ORIGIN: "http://localhost:5173",
  SIWE_DOMAIN: "localhost:5173",
  CHAIN_ID: "11155111",
  RPC_URL: "http://localhost:8545",
  APP_BASE_URL: "http://localhost:5173",
};

describe("loadEnv", () => {
  it("accepts a minimal valid environment and applies defaults", () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(3001);
    expect(env.CONFIRMATIONS).toBe(2);
    expect(env.ENABLE_INDEXER).toBe(true);
    expect(env.FACTORY_ADDRESSES).toEqual([]);
  });

  it("normalises addresses to lowercase and pairs factories with registries", () => {
    const env = loadEnv({ ...base, FACTORY_ADDRESSES: `${A.toUpperCase().replace("0X", "0x")},${B}`, LEGACY_REGISTRY_ADDRESSES: `${B},${A}` });
    expect(env.FACTORY_ADDRESSES).toEqual([A, B]);
    expect(factoryPairs(env)).toEqual([{ factory: A, registry: B }, { factory: B, registry: A }]);
  });

  it("rejects registries that do not line up with factories", () => {
    expect(() => loadEnv({ ...base, FACTORY_ADDRESSES: `${A},${B}`, LEGACY_REGISTRY_ADDRESSES: A })).toThrow(/same order|exactly as many/);
  });

  it("rejects invalid addresses, a bad relayer key and a missing SMTP port", () => {
    expect(() => loadEnv({ ...base, FACTORY_ADDRESSES: "0x123" })).toThrow(/not a valid address/);
    expect(() => loadEnv({ ...base, RELAYER_PRIVATE_KEY: "0xabc" })).toThrow(/32-byte/);
    expect(() => loadEnv({ ...base, SMTP_HOST: "smtp.example.com" })).toThrow(/SMTP_PORT/);
  });

  it("treats empty optional values as unset", () => {
    const env = loadEnv({ ...base, RELAYER_PRIVATE_KEY: "", SMTP_HOST: "" });
    expect(env.RELAYER_PRIVATE_KEY).toBeUndefined();
    expect(env.SMTP_HOST).toBeUndefined();
  });

  it("reports every problem at once", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL.*ALLOWED_ORIGIN|ALLOWED_ORIGIN.*DATABASE_URL/s);
  });
});
