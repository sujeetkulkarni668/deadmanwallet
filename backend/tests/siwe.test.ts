import { describe, expect, it } from "vitest";
import { SiweRejected, checkSiweFields, type SiweFields, type SiweRules } from "../src/auth/siwe.js";

const NOW = Date.parse("2026-12-01T12:00:00.000Z");
const rules: SiweRules = { domain: "localhost:5173", chainId: 11155111, origin: "http://localhost:5173", maxLifetimeMs: 3_600_000, clockSkewMs: 300_000 };
const iso = (ms: number) => new Date(ms).toISOString();

function fields(over: Partial<SiweFields> = {}): SiweFields {
  return {
    domain: "localhost:5173",
    chainId: 11155111,
    uri: "http://localhost:5173",
    nonce: "abcdefgh12345678",
    issuedAt: iso(NOW - 1_000),
    expirationTime: iso(NOW + 600_000),
    ...over,
  };
}
const reason = (f: SiweFields) => {
  try {
    checkSiweFields(f, rules, NOW);
    return null;
  } catch (e) {
    return e instanceof SiweRejected ? e.reason : "other";
  }
};

describe("checkSiweFields", () => {
  it("accepts a well-formed message", () => expect(reason(fields())).toBeNull());
  it("rejects the wrong domain", () => expect(reason(fields({ domain: "evil.example" }))).toBe("domain mismatch"));
  it("rejects the wrong chain", () => expect(reason(fields({ chainId: 1 }))).toBe("chain mismatch"));
  it("rejects a foreign uri origin", () => expect(reason(fields({ uri: "https://evil.example" }))).toBe("uri origin mismatch"));
  it("rejects an invalid uri", () => expect(reason(fields({ uri: "not a url" }))).toBe("invalid uri"));
  it("requires an expiry", () => expect(reason(fields({ expirationTime: undefined }))).toBe("expirationTime is required"));
  it("rejects an expired message", () => expect(reason(fields({ expirationTime: iso(NOW - 1) }))).toBe("message expired"));
  it("rejects an expiry too far away", () => expect(reason(fields({ expirationTime: iso(NOW + 4_000_000) }))).toBe("expirationTime too far in the future"));
  it("requires issuedAt and rejects the future and the stale", () => {
    expect(reason(fields({ issuedAt: undefined }))).toBe("issuedAt is required");
    expect(reason(fields({ issuedAt: iso(NOW + 600_000) }))).toBe("issuedAt is in the future");
    expect(reason(fields({ issuedAt: iso(NOW - 4_000_000), expirationTime: iso(NOW + 1_000) }))).toBe("message is too old");
  });
  it("rejects a not-before in the future", () => expect(reason(fields({ notBefore: iso(NOW + 900_000) }))).toBe("message not yet valid"));
  it("rejects unparsable dates", () => {
    expect(reason(fields({ expirationTime: "tomorrow" }))).toBe("invalid expirationTime");
    expect(reason(fields({ issuedAt: "yesterday" }))).toBe("invalid issuedAt");
  });
});
