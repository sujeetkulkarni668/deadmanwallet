import { describe, expect, it } from "vitest";
import { DAY } from "./format";
import { STAGE, canOwnerRecover, describeStage, timelineOf, type StageInput } from "./stage";

const base: StageInput = {
  stage: STAGE.ACTIVE,
  now: 1_000,
  lastCheckIn: 1_000,
  checkInInterval: 30 * DAY,
  warningWindow: 3 * DAY,
  gracePeriod: 14 * DAY,
  beneficiaryCount: 2,
};
const at = (over: Partial<StageInput>): StageInput => ({ ...base, ...over });

describe("timelineOf", () => {
  it("computes the boundaries the contract uses", () => {
    const t = timelineOf(base);
    expect(t.deadline).toBe(1_000 + 30 * DAY);
    expect(t.warningStart).toBe(1_000 + 27 * DAY);
    expect(t.graceEnd).toBe(1_000 + 44 * DAY);
  });
});

describe("describeStage", () => {
  it("ACTIVE: tells the owner when the warning starts and that recovery is possible", () => {
    const s = describeStage(base);
    expect(s.title).toBe("Active");
    expect(s.next).toContain("27d");
    expect(s.ownerCanRecover).toBe(true);
    expect(s.beneficiariesCanClaim).toBe(false);
    expect(s.severity).toBe("ok");
  });

  it("WARNING and GRACE_PERIOD explain the missed or upcoming deadline", () => {
    expect(describeStage(at({ stage: STAGE.WARNING, now: 1_000 + 28 * DAY })).next).toContain("2d");
    const grace = describeStage(at({ stage: STAGE.GRACE_PERIOD, now: 1_000 + 31 * DAY }));
    expect(grace.trigger).toContain("without a check-in");
    expect(grace.next).toContain("13d");
    expect(grace.next).toContain("Beneficiaries cannot claim yet");
  });

  it("CLAIMABLE allows beneficiaries to claim while owner can still check in before first claim", () => {
    const s = describeStage(at({ stage: STAGE.CLAIMABLE }));
    expect(s.next).toContain("Beneficiaries can now claim");
    expect(s.ownerCanRecover).toBe(true);
    expect(s.beneficiariesCanClaim).toBe(true);
  });

  it("EXECUTED removes owner recovery and keeps claims open", () => {
    const s = describeStage(at({ stage: STAGE.EXECUTED }));
    expect(s.ownerCanRecover).toBe(false);
    expect(s.beneficiariesCanClaim).toBe(true);
    expect(canOwnerRecover(STAGE.EXECUTED)).toBe(false);
    expect(canOwnerRecover(STAGE.CLAIMABLE)).toBe(true);
  });

  it("does not crash on an unknown stage", () => {
    expect(describeStage(at({ stage: 9 })).name).toBe("UNKNOWN");
  });
});
