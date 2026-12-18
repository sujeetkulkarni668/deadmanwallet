import { describe, expect, it } from "vitest";
import { ADVANCE_CALLDATA, assertAllowedCall } from "../src/scheduler/relayer.js";

// Selectors computed independently of ethers (a Keccak-256 implementation checked against transfer(address,uint256) = 0xa9059cbb).
const ADVANCE = "0xea105ac7";
const FINALIZE = "0x4bb278f3";
const CHECK_IN = "0x183ff085";
const CLAIM_ETH = "0x67272999";

describe("relayer allowlist", () => {
  it("the only calldata the relayer builds is advance()", () => {
    expect(ADVANCE_CALLDATA).toBe(ADVANCE);
  });

  it("accepts advance() and nothing else", () => {
    expect(() => assertAllowedCall(ADVANCE)).not.toThrow();
    expect(() => assertAllowedCall(ADVANCE.toUpperCase().replace("0X", "0x"))).not.toThrow();
  });

  it("refuses finalize(), check-in, claims and arbitrary calldata", () => {
    for (const data of [FINALIZE, CHECK_IN, CLAIM_ETH, "0x", ADVANCE + "00", "0xdeadbeef"]) {
      expect(() => assertAllowedCall(data), data).toThrow(/only call advance/);
    }
  });

  it("never includes the finalize selector anywhere in what it can send", () => {
    expect(ADVANCE_CALLDATA.toLowerCase().includes(FINALIZE.slice(2))).toBe(false);
  });
});
