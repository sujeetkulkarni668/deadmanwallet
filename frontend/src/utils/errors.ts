/** Turns wallet, RPC and contract failures into plain language. Never hides a failure and never reports success. */

type Args = readonly unknown[] | undefined;

const MESSAGES: Record<string, (a: Args) => string> = {
  NotOwner: () => "Only the vault owner can do this.",
  NotBeneficiary: () => "Only a beneficiary of this vault can do this.",
  NotGuardian: () => "Only a guardian of this vault can do this.",
  AlreadyExecuted: () => "The vault has already been executed, so this is no longer possible.",
  NotExecuted: () => "The vault has not been executed yet.",
  WrongStage: (a) => `The vault is not in a stage that allows this (current stage: ${stageName(a?.[0])}).`,
  StaleRound: () => "The review round changed since you loaded this page. Refresh and try again.",
  AlreadyApproved: () => "You have already approved in this review round.",
  GuardianConfigInvalid: () => "The guardian configuration is not valid, so approvals are not possible.",
  InvalidGuardianCount: () => "Use 3 to 7 guardians, or none.",
  InvalidThreshold: () => "The threshold must be at least 2 and at least one below the number of guardians.",
  GuardianIsOwner: () => "The owner cannot be a guardian.",
  GuardianIsBeneficiary: () => "A guardian cannot also be a beneficiary.",
  DuplicateGuardian: () => "A guardian address appears twice.",
  BeneficiaryIsOwner: () => "The owner cannot be a beneficiary.",
  BeneficiaryIsGuardian: () => "A beneficiary cannot also be a guardian.",
  DuplicateBeneficiary: () => "A beneficiary address appears twice.",
  ZeroAllocation: () => "Every beneficiary needs at least 0.01%.",
  AllocationNotComplete: () => "Allocations must total exactly 100%.",
  TooManyBeneficiaries: () => "At most 10 beneficiaries.",
  LengthMismatch: () => "Addresses and percentages do not line up.",
  NoBeneficiaries: () => "The vault has no beneficiaries, so it cannot be finalized.",
  ZeroAddress: () => "The zero address is not allowed.",
  ZeroAmount: () => "The amount must be greater than zero.",
  InsufficientBalance: () => "The vault does not hold that much.",
  TooManyTokens: () => "A vault supports at most 8 tokens.",
  TokenAlreadyAllowlisted: () => "That token is already allowlisted.",
  TokenNotAllowlisted: () => "That token is not allowlisted for this vault.",
  TokenNotSupported: () => "That token is not in this factory's curated list.",
  TokenProbeFailed: () => "That token did not respond correctly to a balance check and cannot be added.",
  TransferAmountMismatch: () => "The token delivered a different amount than requested (for example a fee-on-transfer token). The deposit was rejected.",
  TransferFailed: () => "The transfer failed. If you sent to a contract, it may reject ETH.",
  AlreadyClaimed: () => "You have already claimed this asset.",
  NothingToClaim: () => "Your share of this asset rounds down to zero.",
  TokenNotSnapshotted: () => "This token was not part of the vault's snapshot.",
  TokenFailed: () => "This token failed its balance check when the vault was finalized, so its balance cannot be claimed.",
  InvalidRecipient: () => "That recipient is not allowed.",
  InsufficientGas: () => "The transaction did not have enough gas for the finalization checks. Nothing was recorded. Try again with a higher gas limit.",
  InvalidInitialization: () => "This vault is already initialized.",
  ReentrancyGuardReentrantCall: () => "Blocked a reentrant call.",
  SafeERC20FailedOperation: () => "The token transfer failed.",
  IntervalZero: () => "The check-in interval must be greater than zero.",
  WarningWindowZero: () => "The warning window must be greater than zero.",
  GracePeriodZero: () => "The grace period must be greater than zero.",
  ChallengePeriodZero: () => "The challenge period must be greater than zero.",
  WarningNotBelowInterval: () => "The warning window must be shorter than the check-in interval.",
  IntervalBelowFloor: () => "The check-in interval is below the minimum for this profile.",
  WarningBelowFloor: () => "The warning window is below the minimum for this profile.",
  GraceBelowFloor: () => "The grace period is below the minimum for this profile.",
  ChallengeBelowFloor: () => "The challenge period is below the minimum for this profile.",
  IntervalAboveMax: () => "The check-in interval exceeds 3650 days.",
  GraceAboveMax: () => "The grace period exceeds 3650 days.",
  ChallengeAboveMax: () => "The challenge period exceeds 3650 days.",
  UnknownVault: () => "That vault was not created by the registered factory.",
  NotVaultOwner: () => "Only the vault owner can do this.",
  VaultExecuted: () => "The vault has been executed.",
  ZeroManifestHash: () => "The manifest hash is empty.",
};

const STAGES = ["Active", "Warning", "Grace period", "Guardian review", "Final challenge", "Claimable", "Executed"];
function stageName(v: unknown): string {
  const n = typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : NaN;
  return STAGES[n] ?? "unknown";
}

interface LooseError {
  code?: string;
  shortMessage?: string;
  message?: string;
  info?: { error?: { code?: number; message?: string } };
  revert?: { name?: string; args?: Args } | null;
  error?: LooseError;
}

/** Maps a contract custom-error name (and arguments) to a sentence. Unknown names are reported as-is, never swallowed. */
export function messageForContractError(name: string, args?: Args): string {
  const f = MESSAGES[name];
  return f ? f(args) : `The contract rejected this action (${name}).`;
}

export function describeError(err: unknown): string {
  const e = (err ?? {}) as LooseError;
  if (e.code === "ACTION_REJECTED" || e.info?.error?.code === 4001) return "You rejected the request in your wallet. Nothing was sent.";
  if (e.revert?.name) return messageForContractError(e.revert.name, e.revert.args);
  if (e.error) return describeError(e.error);
  switch (e.code) {
    case "INSUFFICIENT_FUNDS": return "Your wallet does not have enough ETH to pay for gas.";
    case "NETWORK_ERROR":
    case "SERVER_ERROR":
    case "TIMEOUT": return "Could not reach the network. Check your connection and try again.";
    case "NONCE_EXPIRED": return "Your wallet's transaction counter is out of sync. Reset the account in your wallet or wait for pending transactions.";
    case "REPLACEMENT_UNDERPRICED": return "A pending transaction with the same nonce needs a higher fee to be replaced.";
    case "TRANSACTION_REPLACED": return "The transaction was replaced or cancelled before it was mined.";
    case "UNPREDICTABLE_GAS_LIMIT": return "The transaction would fail, so it was not sent.";
    default: break;
  }
  return e.shortMessage ?? e.message ?? "Something went wrong.";
}

/** True when the failure means the user declined in the wallet (not an error worth alarming about). */
export const isUserRejection = (err: unknown): boolean => {
  const e = (err ?? {}) as LooseError;
  return e.code === "ACTION_REJECTED" || e.info?.error?.code === 4001;
};
