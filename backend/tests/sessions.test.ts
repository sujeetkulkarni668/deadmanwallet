import { describe, expect, it } from "vitest";
import { randomToken, safeEqual, sha256Hex } from "../src/auth/sessions.js";

describe("session helpers", () => {
  it("hashes deterministically and never returns the input", () => {
    const h = sha256Hex("token");
    expect(h).toBe(sha256Hex("token"));
    expect(h).not.toContain("token");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    // SHA-256("abc") from FIPS 180-2
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("generates long, unique, url-safe tokens", () => {
    const tokens = new Set(Array.from({ length: 500 }, () => randomToken(32)));
    expect(tokens.size).toBe(500);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("compares in constant time and rejects different lengths", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "a")).toBe(false);
  });
});
