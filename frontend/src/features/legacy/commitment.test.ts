import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMMITMENT_TYPEHASH, computeLegacyCommitment, manifestHashOf } from "./commitment";

const vector = JSON.parse(readFileSync(new URL("../../../../shared/test-vectors/legacy-commitment.json", import.meta.url), "utf8")) as {
  typehash: string;
  inputs: { version: number; chainId: number; registry: string; vault: string; owner: string; sequence: number; manifestHash: string };
  commitment: string;
};

describe("legacy commitment (must agree with LegacyManager)", () => {
  it("reproduces the golden typehash computed by an independent Keccak implementation", () => {
    expect(COMMITMENT_TYPEHASH).toBe(vector.typehash);
  });

  it("reproduces the golden commitment computed by an independent Keccak implementation", () => {
    expect(computeLegacyCommitment(vector.inputs)).toBe(vector.commitment);
  });

  it("changes when any single field changes", () => {
    const base = computeLegacyCommitment(vector.inputs);
    const flip = (patch: Partial<typeof vector.inputs>) => computeLegacyCommitment({ ...vector.inputs, ...patch });
    expect(flip({ version: 2 })).not.toBe(base);
    expect(flip({ chainId: 1 })).not.toBe(base);
    expect(flip({ registry: "0x" + "99".repeat(20) })).not.toBe(base);
    expect(flip({ vault: "0x" + "98".repeat(20) })).not.toBe(base);
    expect(flip({ owner: "0x" + "97".repeat(20) })).not.toBe(base);
    expect(flip({ sequence: 2 })).not.toBe(base);
    expect(flip({ manifestHash: "0x" + "45".repeat(32) })).not.toBe(base);
  });

  it("hashes the exact encrypted manifest bytes", () => {
    const a = manifestHashOf(new Uint8Array([1, 2, 3]));
    expect(a).toMatch(/^0x[0-9a-f]{64}$/);
    expect(manifestHashOf(new Uint8Array([1, 2, 3]))).toBe(a);
    expect(manifestHashOf(new Uint8Array([1, 2, 4]))).not.toBe(a);
  });
});
