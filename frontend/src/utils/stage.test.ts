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
  challengePeriod: 7 * DAY,
  quorumReachedAt: 0,
  approvals: 0,
  threshold: 2,
  guardianCount: 3,
  guardianConfigValid: true,
  beneficiaryCount: 3,
};
const at = (over: Partial<StageInput>): StageInput => ({ ...base, ...over });

describe("timelineOf", () => {
  it("computes the boundaries the contract uses", () => {
    const t = timelineOf(base);
    expect(t.deadline).toBe(1_000 + 30 * DAY);
    expect(t.warningStart).toBe(1_000 + 27 * DAY);
    expect(t.graceEnd).toBe(1_000 + 44 * DAY);
    expect(t.challengeEnd).toBeNull();
    expect(timelineOf(at({ quorumReachedAt: 5_000 })).challengeEnd).toBe(5_000 + 7 * DAY);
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
    expect(grace.next).toContain("Guardians cannot act yet");
  });

  it("GUARDIAN_REVIEW shows approval progress and the final challenge length", () => {
    const s = describeStage(at({ stage: STAGE.GUARDIAN_REVIEW, approvals: 1, now: 1_000 + 45 * DAY }));
    expect(s.next).toContain("1 of 2");
    expect(s.next).toContain("7d");
    expect(s.guardianApprovalPending).toBe(true);
  });

  it("GUARDIAN_REVIEW without a valid guardian set says it can never complete", () => {
    const s = describeStage(at({ stage: STAGE.GUARDIAN_REVIEW, guardianConfigValid: false, guardianCount: 0 }));
    expect(s.guardianApprovalPending).toBe(false);
    expect(s.next).toContain("can never be reached");
    expect(s.ownerCanRecover).toBe(true);
  });

  it("FINAL_CHALLENGE counts down to the end of the challenge and keeps recovery open", () => {
    const s = describeStage(at({ stage: STAGE.FINAL_CHALLENGE, quorumReachedAt: 5_000, now: 5_000 + 2 * DAY }));
    expect(s.next).toContain("5d");
    expect(s.ownerCanRecover).toBe(true);
    expect(s.severity).toBe("final");
  });

  it("CLAIMABLE warns that finalization is irreversible and that the owner can still recover until then", () => {
    const s = describeStage(at({ stage: STAGE.CLAIMABLE }));
    expect(s.next).toContain("cannot be undone");
    expect(s.next).toContain("owner can still check in or cancel");
    expect(s.ownerCanRecover).toBe(true);
    expect(s.beneficiariesCanClaim).toBe(false);
  });

  it("EXECUTED removes owner recovery and opens claims", () => {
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
