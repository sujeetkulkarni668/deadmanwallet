import { DAY, formatDateTime, formatDuration } from "./format";

export const STAGE = { ACTIVE: 0, WARNING: 1, GRACE_PERIOD: 2, GUARDIAN_REVIEW: 3, FINAL_CHALLENGE: 4, CLAIMABLE: 5, EXECUTED: 6 } as const;
export const STAGE_NAMES = ["ACTIVE", "WARNING", "GRACE_PERIOD", "GUARDIAN_REVIEW", "FINAL_CHALLENGE", "CLAIMABLE", "EXECUTED"] as const;
export const STAGE_LABEL = ["Active", "Warning", "Grace period", "Guardian review", "Final challenge", "Claimable", "Executed"] as const;

export type Severity = "ok" | "attention" | "critical" | "final";

export interface StageInput {
  stage: number;
  /** Chain time in unix seconds (latest block timestamp, advanced locally between refreshes). */
  now: number;
  lastCheckIn: number;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  challengePeriod: number;
  quorumReachedAt: number;
  approvals: number;
  threshold: number;
  guardianCount: number;
  guardianConfigValid: boolean;
  beneficiaryCount: number;
}

export interface StageInfo {
  name: string;
  title: string;
  /** Why the vault is in this stage. */
  trigger: string;
  /** What happens next, and when. */
  next: string;
  ownerCanRecover: boolean;
  guardianApprovalPending: boolean;
  beneficiariesCanClaim: boolean;
  severity: Severity;
}

export interface Timeline {
  warningStart: number;
  deadline: number;
  graceEnd: number;
  /** Only known once guardian quorum has been reached. */
  challengeEnd: number | null;
}

/** All boundaries use the same half-open rules as the contract's TimingLib. */
export function timelineOf(i: Pick<StageInput, "lastCheckIn" | "checkInInterval" | "warningWindow" | "gracePeriod" | "challengePeriod" | "quorumReachedAt">): Timeline {
  const deadline = i.lastCheckIn + i.checkInInterval;
  return {
    warningStart: deadline - i.warningWindow,
    deadline,
    graceEnd: deadline + i.gracePeriod,
    challengeEnd: i.quorumReachedAt > 0 ? i.quorumReachedAt + i.challengePeriod : null,
  };
}

export function describeStage(i: StageInput): StageInfo {
  const t = timelineOf(i);
  const left = (target: number) => formatDuration(target - i.now);
  const name = STAGE_NAMES[i.stage] ?? "UNKNOWN";
  const title = STAGE_LABEL[i.stage] ?? "Unknown";

  switch (i.stage) {
    case STAGE.ACTIVE:
      return {
        name, title, severity: "ok",
        trigger: `The owner checked in recently (${formatDateTime(i.lastCheckIn)}). The check-in deadline is ${formatDateTime(t.deadline)}.`,
        next: `The warning period starts in ${left(t.warningStart)}. A check-in at any time restarts the timer.`,
        ownerCanRecover: true, guardianApprovalPending: false, beneficiariesCanClaim: false,
      };
    case STAGE.WARNING:
      return {
        name, title, severity: "attention",
        trigger: `The check-in deadline (${formatDateTime(t.deadline)}) is within the ${formatDuration(i.warningWindow)} warning window.`,
        next: `If the owner does not check in within ${left(t.deadline)}, the grace period starts.`,
        ownerCanRecover: true, guardianApprovalPending: false, beneficiariesCanClaim: false,
      };
    case STAGE.GRACE_PERIOD:
      return {
        name, title, severity: "critical",
        trigger: `The check-in deadline passed at ${formatDateTime(t.deadline)} without a check-in.`,
        next: `Guardians cannot act yet. The grace period ends in ${left(t.graceEnd)}. A check-in now restores the vault immediately.`,
        ownerCanRecover: true, guardianApprovalPending: false, beneficiariesCanClaim: false,
      };
    case STAGE.GUARDIAN_REVIEW: {
      const armed = i.guardianConfigValid;
      return {
        name, title, severity: "critical",
        trigger: `The grace period ended at ${formatDateTime(t.graceEnd)} and guardian quorum has not been reached.`,
        next: armed
          ? `Guardians may approve. ${i.approvals} of ${i.threshold} required approvals so far. When quorum is reached, a ${formatDuration(i.challengePeriod)} final challenge period begins. The owner can still check in or cancel.`
          : "No valid guardian set is configured, so quorum can never be reached and the vault cannot become claimable. The owner can check in at any time.",
        ownerCanRecover: true, guardianApprovalPending: armed, beneficiariesCanClaim: false,
      };
    }
    case STAGE.FINAL_CHALLENGE:
      return {
        name, title, severity: "final",
        trigger: `Guardian quorum was reached at ${formatDateTime(i.quorumReachedAt)}.`,
        next: `The challenge period ends in ${t.challengeEnd === null ? "—" : left(t.challengeEnd)}. The owner can still check in or cancel. After that, anyone can finalize.`,
        ownerCanRecover: true, guardianApprovalPending: false, beneficiariesCanClaim: false,
      };
    case STAGE.CLAIMABLE:
      return {
        name, title, severity: "final",
        trigger: "The final challenge period has ended.",
        next: "Anyone can finalize the vault now. Finalization cannot be undone. Until a finalize transaction is mined, the owner can still check in or cancel.",
        ownerCanRecover: true, guardianApprovalPending: false, beneficiariesCanClaim: false,
      };
    case STAGE.EXECUTED:
      return {
        name, title, severity: "final",
        trigger: "The vault was finalized. ETH and token balances were snapshotted at that moment.",
        next: i.beneficiaryCount > 0 ? "Beneficiaries claim their share from the snapshot, one claim per asset. The owner can no longer act." : "The vault is executed.",
        ownerCanRecover: false, guardianApprovalPending: false, beneficiariesCanClaim: true,
      };
    default:
      return { name, title, severity: "attention", trigger: "The stage is not recognised by this version of the app.", next: "", ownerCanRecover: false, guardianApprovalPending: false, beneficiariesCanClaim: false };
  }
}

/** True while an owner action would still stop the process. */
export const canOwnerRecover = (stage: number): boolean => stage !== STAGE.EXECUTED;

export { DAY };
