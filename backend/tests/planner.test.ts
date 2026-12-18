import { describe, expect, it } from "vitest";
import { STAGE, planNotifications, type PlanInput } from "../src/notifications/planner.js";

const DAY = 86_400;
const T0 = 1_800_000_000;

function input(over: Partial<PlanInput>): PlanInput {
  return {
    stage: STAGE.ACTIVE,
    lastCheckIn: T0,
    reviewRound: 3,
    quorumReachedAt: 0,
    checkInInterval: 30 * DAY,
    warningWindow: 3 * DAY,
    gracePeriod: 14 * DAY,
    challengePeriod: 7 * DAY,
    ...over,
  };
}

const kinds = (p: ReturnType<typeof planNotifications>) => p.map((x) => x.kind);

describe("planNotifications", () => {
  const deadline = T0 + 30 * DAY;
  const warningStart = deadline - 3 * DAY;

  it("sends nothing early in an active cycle", () => {
    expect(planNotifications(input({}), T0 + DAY)).toEqual([]);
  });

  it("sends the check-in reminder inside the lead window while still ACTIVE", () => {
    const lead = 3 * DAY; // min(7 days, warning window)
    expect(kinds(planNotifications(input({}), warningStart - lead - 1))).toEqual([]);
    expect(kinds(planNotifications(input({}), warningStart - lead))).toEqual(["CHECKIN_REMINDER"]);
  });

  it("sends only the warning notice once the stage is WARNING (no stale reminder)", () => {
    expect(kinds(planNotifications(input({ stage: STAGE.WARNING }), warningStart + 1))).toEqual(["WARNING_STARTED"]);
  });

  it("walks the stages: grace, guardian review", () => {
    expect(kinds(planNotifications(input({ stage: STAGE.GRACE_PERIOD }), deadline))).toEqual(["GRACE_STARTED"]);
    expect(kinds(planNotifications(input({ stage: STAGE.GUARDIAN_REVIEW }), deadline + 14 * DAY))).toEqual(["GUARDIAN_REVIEW_STARTED"]);
  });

  it("schedules the challenge notices relative to the quorum time", () => {
    const q = deadline + 15 * DAY;
    const s = input({ stage: STAGE.FINAL_CHALLENGE, quorumReachedAt: q });
    expect(kinds(planNotifications(s, q))).toEqual(["FINAL_CHALLENGE_STARTED"]);
    expect(kinds(planNotifications(s, q + Math.floor((7 * DAY) / 2)))).toEqual(["FINAL_CHALLENGE_STARTED", "CHALLENGE_MIDPOINT"]);
    expect(kinds(planNotifications(s, q + Math.floor((7 * DAY * 3) / 4)))).toEqual(["FINAL_CHALLENGE_STARTED", "CHALLENGE_MIDPOINT", "CHALLENGE_FINAL_QUARTER"]);
  });

  it("announces CLAIMABLE to owner, guardians and beneficiaries", () => {
    const q = deadline + 15 * DAY;
    const [p] = planNotifications(input({ stage: STAGE.CLAIMABLE, quorumReachedAt: q }), q + 7 * DAY);
    expect(p?.kind).toBe("CLAIMABLE");
    expect(p?.audience).toEqual(["owner", "guardian", "beneficiary"]);
  });

  it("after execution notifies beneficiaries that claims are available", () => {
    const planned = planNotifications(input({ stage: STAGE.EXECUTED, quorumReachedAt: T0 + 1 }), T0 + 100 * DAY);
    expect(kinds(planned)).toEqual(["EXECUTED", "CLAIMS_AVAILABLE"]);
    expect(planned.find((p) => p.kind === "CLAIMS_AVAILABLE")?.audience).toEqual(["beneficiary"]);
  });

  it("uses different dedupe keys after a recovery (new check-in or new review round)", () => {
    const a = planNotifications(input({ stage: STAGE.WARNING }), warningStart + 1)[0]!;
    const afterCheckIn = planNotifications(input({ stage: STAGE.WARNING, lastCheckIn: T0 + 40 * DAY }), T0 + 40 * DAY + 28 * DAY)[0]!;
    const newRound = planNotifications(input({ stage: STAGE.WARNING, reviewRound: 4 }), warningStart + 1)[0]!;
    expect(new Set([a.dedupeKey, afterCheckIn.dedupeKey, newRound.dedupeKey]).size).toBe(3);
  });

  it("keeps the terminal notices' keys stable so they are sent once", () => {
    const planned = planNotifications(input({ stage: STAGE.EXECUTED }), T0 + 100 * DAY);
    expect(planned.map((p) => p.dedupeKey)).toEqual(["EXECUTED", "CLAIMS_AVAILABLE"]);
  });

  it("scales the reminder lead for short demo timings", () => {
    const demo = input({ checkInInterval: 300, warningWindow: 60, gracePeriod: 120, challengePeriod: 120 });
    const demoWarningStart = T0 + 300 - 60;
    expect(kinds(planNotifications(demo, demoWarningStart - 61))).toEqual([]);
    expect(kinds(planNotifications(demo, demoWarningStart - 60))).toEqual(["CHECKIN_REMINDER"]);
  });
});
