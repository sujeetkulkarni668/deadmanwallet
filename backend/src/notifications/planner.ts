/** Pure planning of lifecycle notifications. Reads chain state in, returns what is due. Changes nothing anywhere. */

export const STAGE = {
  ACTIVE: 0,
  WARNING: 1,
  GRACE_PERIOD: 2,
  GUARDIAN_REVIEW: 3,
  FINAL_CHALLENGE: 4,
  CLAIMABLE: 5,
  EXECUTED: 6,
} as const;

export type NotificationKind =
  | "CHECKIN_REMINDER"
  | "WARNING_STARTED"
  | "GRACE_STARTED"
  | "GUARDIAN_REVIEW_STARTED"
  | "FINAL_CHALLENGE_STARTED"
  | "CHALLENGE_MIDPOINT"
  | "CHALLENGE_FINAL_QUARTER"
  | "CLAIMABLE"
  | "EXECUTED"
  | "CLAIMS_AVAILABLE";

export type Category = "reminders" | "lifecycle" | "claims";
export type Role = "owner" | "guardian" | "beneficiary";

export interface PlanInput {
  /** Value of `stage()` read from the chain (the contract derives it; it is never recomputed here). */
  stage: number;
  lastCheckIn: number;
  reviewRound: number;
  quorumReachedAt: number;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  challengePeriod: number;
}

export interface Planned {
  kind: NotificationKind;
  /** Unix seconds at which the notification becomes due. */
  dueAt: number;
  /** Unique per vault cycle: a new check-in or a new review round produces new keys. */
  dedupeKey: string;
  audience: readonly Role[];
  category: Category;
}

const AUDIENCE: Record<NotificationKind, readonly Role[]> = {
  CHECKIN_REMINDER: ["owner"],
  WARNING_STARTED: ["owner"],
  GRACE_STARTED: ["owner"],
  GUARDIAN_REVIEW_STARTED: ["owner", "guardian"],
  FINAL_CHALLENGE_STARTED: ["owner", "guardian"],
  CHALLENGE_MIDPOINT: ["owner", "guardian"],
  CHALLENGE_FINAL_QUARTER: ["owner", "guardian"],
  CLAIMABLE: ["owner", "guardian", "beneficiary"],
  EXECUTED: ["owner", "guardian"],
  CLAIMS_AVAILABLE: ["beneficiary"],
};

const CATEGORY: Record<NotificationKind, Category> = {
  CHECKIN_REMINDER: "reminders",
  WARNING_STARTED: "lifecycle",
  GRACE_STARTED: "lifecycle",
  GUARDIAN_REVIEW_STARTED: "lifecycle",
  FINAL_CHALLENGE_STARTED: "lifecycle",
  CHALLENGE_MIDPOINT: "lifecycle",
  CHALLENGE_FINAL_QUARTER: "lifecycle",
  CLAIMABLE: "claims",
  EXECUTED: "claims",
  CLAIMS_AVAILABLE: "claims",
};

const SEVEN_DAYS = 7 * 24 * 60 * 60;

/**
 * Returns the notifications that are due now AND still relevant to the vault's current stage. A reminder for a
 * phase the vault has already left is never returned, so stale messages are not sent after an owner check-in.
 */
export function planNotifications(s: PlanInput, nowSec: number): Planned[] {
  const deadline = s.lastCheckIn + s.checkInInterval;
  const warningStart = deadline - s.warningWindow;
  const lead = Math.min(SEVEN_DAYS, s.warningWindow);
  const cycle = `${s.lastCheckIn}:${s.reviewRound}`;
  const q = s.quorumReachedAt;

  const due: [NotificationKind, number][] = [];
  switch (s.stage) {
    case STAGE.ACTIVE:
      due.push(["CHECKIN_REMINDER", warningStart - lead]);
      break;
    case STAGE.WARNING:
      due.push(["WARNING_STARTED", warningStart]);
      break;
    case STAGE.GRACE_PERIOD:
      due.push(["GRACE_STARTED", deadline]);
      break;
    case STAGE.GUARDIAN_REVIEW:
      due.push(["GUARDIAN_REVIEW_STARTED", deadline + s.gracePeriod]);
      break;
    case STAGE.FINAL_CHALLENGE:
      due.push(
        ["FINAL_CHALLENGE_STARTED", q],
        ["CHALLENGE_MIDPOINT", q + Math.floor(s.challengePeriod / 2)],
        ["CHALLENGE_FINAL_QUARTER", q + Math.floor((s.challengePeriod * 3) / 4)],
      );
      break;
    case STAGE.CLAIMABLE:
      due.push(["CLAIMABLE", q + s.challengePeriod]);
      break;
    case STAGE.EXECUTED:
      due.push(["EXECUTED", 0], ["CLAIMS_AVAILABLE", 0]);
      break;
    default:
      break;
  }

  return due
    .filter(([, dueAt]) => dueAt <= nowSec)
    .map(([kind, dueAt]) => ({
      kind,
      dueAt,
      dedupeKey: kind === "EXECUTED" || kind === "CLAIMS_AVAILABLE" ? kind : `${kind}:${cycle}`,
      audience: AUDIENCE[kind],
      category: CATEGORY[kind],
    }));
}
