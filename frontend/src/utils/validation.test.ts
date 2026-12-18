import { describe, expect, it } from "vitest";
import { DAY } from "./format";
import { validateBeneficiaries, validateGuardians, validateTimings } from "./validation";

const A = (n: number) => "0x" + n.toString(16).padStart(40, "0");
const OWNER = A(0xa1);
const ctxB = { owner: OWNER, guardians: [A(0xc1), A(0xc2), A(0xc3)] };
const ctxG = { owner: OWNER, beneficiaries: [A(0xb1), A(0xb2)] };
const has = (errs: string[], text: string) => errs.some((e) => e.includes(text));

describe("validateBeneficiaries", () => {
  it("accepts a complete list and returns basis points in row order", () => {
    const r = validateBeneficiaries([{ address: A(0xb1), percent: "50" }, { address: A(0xb2), percent: "30" }, { address: A(0xb3), percent: "20" }], ctxB);
    expect(r.errors).toEqual([]);
    expect(r.bps).toEqual([5000, 3000, 2000]);
    expect(r.totalBps).toBe(10_000);
  });

  it("allows an empty list (it clears the beneficiaries)", () => {
    expect(validateBeneficiaries([], ctxB)).toEqual({ errors: [], bps: [], totalBps: 0 });
  });

  it("requires the total to be exactly 100%", () => {
    const r = validateBeneficiaries([{ address: A(0xb1), percent: "50" }, { address: A(0xb2), percent: "49.99" }], ctxB);
    expect(has(r.errors, "exactly 100%")).toBe(true);
  });

  it("rejects bad addresses, the zero address, the owner, guardians and duplicates", () => {
    const rows = [
      { address: "0x123", percent: "10" },
      { address: "0x" + "0".repeat(40), percent: "10" },
      { address: OWNER, percent: "10" },
      { address: ctxB.guardians[0]!, percent: "10" },
      { address: A(0xb1), percent: "10" },
      { address: A(0xb1), percent: "10" },
    ];
    const r = validateBeneficiaries(rows, ctxB);
    expect(has(r.errors, "Row 1: not a valid address")).toBe(true);
    expect(has(r.errors, "Row 2: the zero address")).toBe(true);
    expect(has(r.errors, "Row 3: the owner")).toBe(true);
    expect(has(r.errors, "Row 4: a guardian")).toBe(true);
    expect(has(r.errors, "Row 6: duplicate")).toBe(true);
    expect(r.bps).toBeNull();
  });

  it("rejects unusable percentages and more than ten rows", () => {
    expect(has(validateBeneficiaries([{ address: A(0xb1), percent: "abc" }], ctxB).errors, "percentage")).toBe(true);
    expect(has(validateBeneficiaries([{ address: A(0xb1), percent: "0" }], ctxB).errors, "percentage")).toBe(true);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ address: A(0x100 + i), percent: "9" }));
    expect(has(validateBeneficiaries(eleven, ctxB).errors, "At most 10")).toBe(true);
  });
});

describe("validateGuardians", () => {
  const three = [A(0xc1), A(0xc2), A(0xc3)];

  it("accepts 3 guardians with threshold 2, 7 with 6, and an empty set with threshold 0", () => {
    expect(validateGuardians(three, 2, ctxG).errors).toEqual([]);
    expect(validateGuardians(Array.from({ length: 7 }, (_, i) => A(0x200 + i)), 6, ctxG).errors).toEqual([]);
    expect(validateGuardians([], 0, ctxG).errors).toEqual([]);
  });

  it("enforces counts and thresholds", () => {
    expect(has(validateGuardians([A(0xc1), A(0xc2)], 2, ctxG).errors, "3 to 7")).toBe(true);
    expect(has(validateGuardians(Array.from({ length: 8 }, (_, i) => A(0x200 + i)), 2, ctxG).errors, "3 to 7")).toBe(true);
    expect(has(validateGuardians(three, 1, ctxG).errors, "at least 2")).toBe(true);
    expect(has(validateGuardians(three, 3, ctxG).errors, "one more guardian")).toBe(true);
    expect(has(validateGuardians([], 2, ctxG).errors, "threshold 0")).toBe(true);
  });

  it("enforces exclusivity with the owner and beneficiaries, and rejects duplicates and bad addresses", () => {
    expect(has(validateGuardians([OWNER, A(0xc2), A(0xc3)], 2, ctxG).errors, "owner")).toBe(true);
    expect(has(validateGuardians([ctxG.beneficiaries[0]!, A(0xc2), A(0xc3)], 2, ctxG).errors, "beneficiary")).toBe(true);
    expect(has(validateGuardians([A(0xc1), A(0xc1), A(0xc3)], 2, ctxG).errors, "duplicate")).toBe(true);
    expect(has(validateGuardians(["nope", A(0xc2), A(0xc3)], 2, ctxG).errors, "not a valid address")).toBe(true);
  });
});

describe("validateTimings", () => {
  const prod = { minInterval: 30 * DAY, minWarning: 3 * DAY, minGrace: 14 * DAY, minChallenge: 7 * DAY };
  const demo = { minInterval: 300, minWarning: 60, minGrace: 120, minChallenge: 120 };
  const ok = { checkInInterval: 30 * DAY, warningWindow: 3 * DAY, gracePeriod: 14 * DAY, challengePeriod: 7 * DAY };

  it("accepts values at the production and demo floors", () => {
    expect(validateTimings(ok, prod)).toEqual([]);
    expect(validateTimings({ checkInInterval: 300, warningWindow: 60, gracePeriod: 120, challengePeriod: 120 }, demo)).toEqual([]);
  });

  it("requires the warning window to be strictly shorter than the interval", () => {
    expect(has(validateTimings({ ...ok, warningWindow: 30 * DAY }, prod), "shorter than the check-in interval")).toBe(true);
    expect(validateTimings({ ...ok, warningWindow: 30 * DAY - 1 }, prod)).toEqual([]);
  });

  it("rejects zero values, values below the floors and values above the maximum", () => {
    expect(has(validateTimings({ ...ok, gracePeriod: 0 }, prod), "grace period must be greater than zero")).toBe(true);
    expect(has(validateTimings({ ...ok, challengePeriod: 7 * DAY - 1 }, prod), "challenge period is below")).toBe(true);
    expect(has(validateTimings({ ...ok, checkInInterval: 29 * DAY }, prod), "interval is below")).toBe(true);
    expect(has(validateTimings({ ...ok, gracePeriod: 3651 * DAY }, prod), "3650-day")).toBe(true);
    expect(validateTimings({ ...ok, checkInInterval: 3650 * DAY, gracePeriod: 3650 * DAY, challengePeriod: 3650 * DAY }, prod)).toEqual([]);
  });

  it("demo-level timings are rejected by the production floors", () => {
    expect(validateTimings({ checkInInterval: 300, warningWindow: 60, gracePeriod: 120, challengePeriod: 120 }, prod).length).toBeGreaterThan(0);
  });
});
