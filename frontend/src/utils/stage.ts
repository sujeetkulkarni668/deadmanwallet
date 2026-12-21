import { DAY, formatDateTime, formatDuration } from "./format";

export const STAGE = { ACTIVE: 0, WARNING: 1, GRACE_PERIOD: 2, CLAIMABLE: 3, EXECUTED: 4 } as const;
export const STAGE_NAMES = ["ACTIVE", "WARNING", "GRACE_PERIOD", "CLAIMABLE", "EXECUTED"] as const;
export const STAGE_LABEL = ["Active", "Warning", "Grace period", "Claimable", "Executed"] as const;

export type Severity = "ok" | "attention" | "critical" | "final";

export interface StageInput {
  stage: number;
  now: number;
  lastCheckIn: number;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  beneficiaryCount: number;
}

export interface StageInfo {
  name: string;
  title: string;
  trigger: string;
  next: string;
  ownerCanRecover: boolean;
  beneficiariesCanClaim: boolean;
  severity: Severity;
}

export interface Timeline {
  warningStart: number;
  deadline: number;
  graceEnd: number;
}

export function timelineOf(i: Pick<StageInput, "lastCheckIn" | "checkInInterval" | "warningWindow" | "gracePeriod">): Timeline {
  const deadline = i.lastCheckIn + i.checkInInterval;
  return {
    warningStart: deadline - i.warningWindow,
    deadline,
    graceEnd: deadline + i.gracePeriod,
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
        ownerCanRecover: true, beneficiariesCanClaim: false,
      };
    case STAGE.WARNING:
      return {
        name, title, severity: "attention",
        trigger: `The check-in deadline (${formatDateTime(t.deadline)}) is within the ${formatDuration(i.warningWindow)} warning window.`,
        next: `If the owner does not check in within ${left(t.deadline)}, the grace period starts.`,
        ownerCanRecover: true, beneficiariesCanClaim: false,
      };
    case STAGE.GRACE_PERIOD:
      return {
        name, title, severity: "critical",
        trigger: `The check-in deadline passed at ${formatDateTime(t.deadline)} without a check-in.`,
        next: `Beneficiaries cannot claim yet. The grace period ends in ${left(t.graceEnd)}. A check-in now restores the vault immediately.`,
        ownerCanRecover: true, beneficiariesCanClaim: false,
      };
    case STAGE.CLAIMABLE:
      return {
        name, title, severity: "final",
        trigger: `The grace period ended at ${formatDateTime(t.graceEnd)} without an owner check-in.`,
        next: "Beneficiaries can now claim their ETH share directly from the Claim Assets page. Until the first claim is mined, the owner can still check in.",
        ownerCanRecover: true, beneficiariesCanClaim: true,
      };
    case STAGE.EXECUTED:
      return {
        name, title, severity: "final",
        trigger: "A beneficiary has claimed, snapshotting the vault balance.",
        next: i.beneficiaryCount > 0 ? "Remaining beneficiaries can claim their share from the snapshot. The owner can no longer act." : "The vault is executed.",
        ownerCanRecover: false, beneficiariesCanClaim: true,
      };
    default:
      return { name, title, severity: "attention", trigger: "The stage is not recognised by this version of the app.", next: "", ownerCanRecover: false, beneficiariesCanClaim: false };
  }
}

export const canOwnerRecover = (stage: number): boolean => stage !== STAGE.EXECUTED;

export { DAY };
