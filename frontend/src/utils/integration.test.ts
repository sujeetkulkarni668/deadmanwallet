import { describe, expect, it } from "vitest";
import { MAX_BENEFICIARIES, MAX_GUARDIANS, validateBeneficiaries, validateGuardians, validateTimings } from "./validation";
import { describeStage, STAGE } from "./stage";
import { parseUnitsStr, formatUnitsStr } from "./format";

describe("Frontend integration & domain logic", () => {
  it("enforces exact 10,000 bps beneficiary allocations and exclusivity", () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const g1 = "0x2222222222222222222222222222222222222222";
    const b1 = "0x3333333333333333333333333333333333333333";
    const b2 = "0x4444444444444444444444444444444444444444";

    const ok = validateBeneficiaries(
      [
        { address: b1, percent: "60" },
        { address: b2, percent: "40" },
      ],
      { owner, guardians: [g1] },
    );
    expect(ok.errors).toEqual([]);
    expect(ok.bps).toEqual([6000, 4000]);
    expect(ok.totalBps).toBe(10_000);

    const badSum = validateBeneficiaries(
      [
        { address: b1, percent: "60" },
        { address: b2, percent: "30" },
      ],
      { owner, guardians: [g1] },
    );
    expect(badSum.errors.length).toBeGreaterThan(0);

    const guardianConflict = validateBeneficiaries([{ address: g1, percent: "100" }], { owner, guardians: [g1] });
    expect(guardianConflict.errors.length).toBeGreaterThan(0);
    expect(MAX_BENEFICIARIES).toBe(10);
    expect(MAX_GUARDIANS).toBe(7);
  });

  it("validates guardian quorum bounds and timing bounds", () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const g1 = "0x2222222222222222222222222222222222222222";
    const g2 = "0x3333333333333333333333333333333333333333";
    const g3 = "0x4444444444444444444444444444444444444444";

    expect(validateGuardians([g1, g2, g3], 2, { owner, beneficiaries: [] }).errors).toEqual([]);
    expect(validateGuardians([g1, g2, g3], 3, { owner, beneficiaries: [] }).errors.length).toBeGreaterThan(0);

    const bounds = { minInterval: 300, minWarning: 60, minGrace: 120, minChallenge: 120 };
    expect(validateTimings({ checkInInterval: 300, warningWindow: 60, gracePeriod: 120, challengePeriod: 120 }, bounds)).toEqual([]);
    expect(validateTimings({ checkInInterval: 300, warningWindow: 300, gracePeriod: 120, challengePeriod: 120 }, bounds).length).toBeGreaterThan(0);
  });

  it("formats and parses token units and derives stage descriptions accurately", () => {
    const wei = parseUnitsStr("1.5", 18);
    expect(wei).toBe(1_500_000_000_000_000_000n);
    expect(formatUnitsStr(wei!, 18)).toBe("1.5");

    const info = describeStage({
      stage: STAGE.FINAL_CHALLENGE,
      now: 1000,
      lastCheckIn: 100,
      checkInInterval: 300,
      warningWindow: 60,
      gracePeriod: 120,
      challengePeriod: 200,
      quorumReachedAt: 900,
      approvals: 2,
      threshold: 2,
      guardianCount: 3,
      guardianConfigValid: true,
      beneficiaryCount: 1,
    });
    expect(info.ownerCanRecover).toBe(true);
    expect(info.beneficiariesCanClaim).toBe(false);
    expect(info.severity).toBe("final");
  });
});
