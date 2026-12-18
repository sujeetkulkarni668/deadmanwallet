import { Contract, type Provider } from "ethers";
import { VAULT_ABI } from "./abi.generated.js";

/** What the notification planner needs. All values come from the chain, never from the database. */
export interface VaultState {
  owner: string;
  stage: number;
  recordedStage: number;
  executed: boolean;
  lastCheckIn: number;
  reviewRound: number;
  quorumReachedAt: number;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  challengePeriod: number;
  beneficiaries: string[];
  guardians: string[];
}

interface VaultView {
  owner(): Promise<string>;
  stage(): Promise<bigint>;
  recordedStage(): Promise<bigint>;
  executed(): Promise<boolean>;
  lastCheckIn(): Promise<bigint>;
  reviewRound(): Promise<bigint>;
  quorumReachedAt(): Promise<bigint>;
  timings(): Promise<{ checkInInterval: bigint; warningWindow: bigint; gracePeriod: bigint; challengePeriod: bigint }>;
  beneficiaries(): Promise<{ accounts: string[] }>;
  guardians(): Promise<string[]>;
}

export async function readVaultState(provider: Provider, vaultAddress: string): Promise<VaultState> {
  const v = new Contract(vaultAddress, VAULT_ABI, provider) as unknown as VaultView;
  const [owner, stage, recordedStage, executed, lastCheckIn, reviewRound, quorumReachedAt, t, ben, guardians] = await Promise.all([
    v.owner(), v.stage(), v.recordedStage(), v.executed(), v.lastCheckIn(), v.reviewRound(), v.quorumReachedAt(),
    v.timings(), v.beneficiaries(), v.guardians(),
  ]);
  return {
    owner: owner.toLowerCase(),
    stage: Number(stage),
    recordedStage: Number(recordedStage),
    executed,
    lastCheckIn: Number(lastCheckIn),
    reviewRound: Number(reviewRound),
    quorumReachedAt: Number(quorumReachedAt),
    checkInInterval: Number(t.checkInInterval),
    warningWindow: Number(t.warningWindow),
    gracePeriod: Number(t.gracePeriod),
    challengePeriod: Number(t.challengePeriod),
    beneficiaries: ben.accounts.map((a) => a.toLowerCase()),
    guardians: guardians.map((a) => a.toLowerCase()),
  };
}
