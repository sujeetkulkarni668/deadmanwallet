import { Contract, type ContractRunner, type ContractTransactionResponse, type Provider } from "ethers";
import { ERC20_ABI, FACTORY_ABI, LEGACY_ABI, VAULT_ABI } from "./abi.generated";
import { FACTORIES, type FactoryInfo, type ProfileKey } from "./config";

// ---------------------------------------------------------------- typed contract surfaces

type Method<A extends unknown[], R = ContractTransactionResponse> = ((...args: A) => Promise<R>) & {
  estimateGas(...args: A): Promise<bigint>;
  staticCall(...args: A): Promise<unknown>;
};

export interface TimingsStruct {
  checkInInterval: bigint;
  warningWindow: bigint;
  gracePeriod: bigint;
  challengePeriod: bigint;
}

interface TimingsResult { checkInInterval: bigint; warningWindow: bigint; gracePeriod: bigint; challengePeriod: bigint }
interface BoundsResult { minInterval: bigint; minWarning: bigint; minGrace: bigint; minChallenge: bigint }
interface TokenInfoResult { allowlisted: boolean; status: bigint; snapshot: bigint; claimedTotal: bigint }
interface PreviewItem { token: string; ok: boolean; balance: bigint; reason: bigint }

export interface VaultContract {
  target: string;
  owner(): Promise<string>;
  securityProfile(): Promise<bigint>;
  executed(): Promise<boolean>;
  recordedStage(): Promise<bigint>;
  factory(): Promise<string>;
  lastCheckIn(): Promise<bigint>;
  stage(): Promise<bigint>;
  deadline(): Promise<bigint>;
  timings(): Promise<TimingsResult>;
  bounds(): Promise<BoundsResult>;
  beneficiaries(): Promise<{ accounts: string[]; shares: bigint[] }>;
  guardians(): Promise<string[]>;
  threshold(): Promise<bigint>;
  reviewRound(): Promise<bigint>;
  quorumReachedAt(): Promise<bigint>;
  approvalCount(round: bigint): Promise<bigint>;
  hasApproved(round: bigint, who: string): Promise<boolean>;
  guardianConfigValid(): Promise<boolean>;
  tokenList(): Promise<string[]>;
  tokenInfo(token: string): Promise<TokenInfoResult>;
  ethSnapshot(): Promise<bigint>;
  ethClaimedTotal(): Promise<bigint>;
  entitlement(asset: string, who: string): Promise<bigint>;
  hasClaimed(asset: string, who: string): Promise<boolean>;
  previewSnapshot(): Promise<{ ethBalance: bigint; items: PreviewItem[] }>;
  // writes
  checkIn: Method<[]>;
  cancelInheritance: Method<[]>;
  setTimings: Method<[TimingsStruct]>;
  setBeneficiaries: Method<[string[], number[]]>;
  setGuardians: Method<[string[], number]>;
  addToken: Method<[string]>;
  removeToken: Method<[string]>;
  depositToken: Method<[string, bigint]>;
  withdrawETH: Method<[bigint]>;
  withdrawToken: Method<[string, bigint]>;
  approve: Method<[bigint]>;
  advance: Method<[]>;
  finalize: Method<[]>;
  claimETH: Method<[]>;
  claimETHTo: Method<[string]>;
  claimToken: Method<[string]>;
  claimTokenTo: Method<[string, string]>;
}

export interface FactoryContract {
  target: string;
  createVault: Method<[TimingsStruct]>;
  isVault(address: string): Promise<boolean>;
  supportedTokens(): Promise<string[]>;
  bounds(): Promise<BoundsResult>;
  securityProfile(): Promise<bigint>;
  vaultsOf(owner: string): Promise<string[]>;
}

export interface LegacyContract {
  target: string;
  commit: Method<[string, string]>;
  latestSequence(vault: string): Promise<bigint>;
  verify(vault: string, sequence: bigint, version: number, manifestHash: string): Promise<boolean>;
}

interface Erc20Contract {
  name(): Promise<string>;
  symbol(): Promise<string>;
  decimals(): Promise<bigint>;
  balanceOf(who: string): Promise<bigint>;
  allowance(owner: string, spender: string): Promise<bigint>;
  approve: Method<[string, bigint]>;
}

export const vaultAt = (runner: ContractRunner, address: string) => new Contract(address, VAULT_ABI, runner) as unknown as VaultContract;
export const factoryAt = (runner: ContractRunner, address: string) => new Contract(address, FACTORY_ABI, runner) as unknown as FactoryContract;
export const legacyAt = (runner: ContractRunner, address: string) => new Contract(address, LEGACY_ABI, runner) as unknown as LegacyContract;
export const erc20At = (runner: ContractRunner, address: string) => new Contract(address, ERC20_ABI, runner) as unknown as Erc20Contract;

// ---------------------------------------------------------------- read model

export interface TokenMeta {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
}

export interface TokenView extends TokenMeta {
  allowlisted: boolean;
  /** 0 = not snapshotted, 1 = snapshotted, 2 = failed (permanently stranded) */
  status: number;
  snapshot: bigint;
  claimedTotal: bigint;
  /** Live balance of the vault. After execution entitlements ignore it and use `snapshot`. */
  balance: bigint;
}

export interface VaultModel {
  address: string;
  owner: string;
  profile: ProfileKey | "UNSET";
  factory: string;
  stage: number;
  recordedStage: number;
  executed: boolean;
  lastCheckIn: number;
  deadline: number;
  timings: { checkInInterval: number; warningWindow: number; gracePeriod: number; challengePeriod: number };
  bounds: { minInterval: number; minWarning: number; minGrace: number; minChallenge: number };
  beneficiaries: { address: string; bps: number }[];
  guardians: string[];
  threshold: number;
  reviewRound: bigint;
  approvals: number;
  quorumReachedAt: number;
  guardianConfigValid: boolean;
  ethBalance: bigint;
  ethSnapshot: bigint;
  ethClaimedTotal: bigint;
  tokens: TokenView[];
  /** Latest block timestamp at fetch time and the local time of the fetch, to advance chain time between refreshes. */
  blockTimestamp: number;
  fetchedAtMs: number;
}

export async function readTokenMeta(provider: Provider, address: string): Promise<TokenMeta> {
  const t = erc20At(provider, address);
  const [symbol, name, decimals] = await Promise.all([
    t.symbol().catch(() => "TOKEN"),
    t.name().catch(() => "Unknown token"),
    t.decimals().catch(() => 18n),
  ]);
  return { address, symbol, name, decimals: Number(decimals) };
}

const profileOf = (n: bigint): VaultModel["profile"] => (n === 1n ? "PRODUCTION" : n === 2n ? "DEMO" : "UNSET");

export async function readVault(provider: Provider, address: string): Promise<VaultModel> {
  const v = vaultAt(provider, address);
  const [owner, profile, executed, recordedStage, factory, lastCheckIn, stage, deadline, timings, bounds, ben, guardians, threshold, reviewRound, quorum, configValid, tokenList, ethSnapshot, ethClaimedTotal, ethBalance, block] =
    await Promise.all([
      v.owner(), v.securityProfile(), v.executed(), v.recordedStage(), v.factory(), v.lastCheckIn(), v.stage(), v.deadline(),
      v.timings(), v.bounds(), v.beneficiaries(), v.guardians(), v.threshold(), v.reviewRound(), v.quorumReachedAt(),
      v.guardianConfigValid(), v.tokenList(), v.ethSnapshot(), v.ethClaimedTotal(), provider.getBalance(address), provider.getBlock("latest"),
    ]);

  const approvals = await v.approvalCount(reviewRound);
  const tokens = await Promise.all(
    tokenList.map(async (token): Promise<TokenView> => {
      const [info, meta, balance] = await Promise.all([v.tokenInfo(token), readTokenMeta(provider, token), erc20At(provider, token).balanceOf(address).catch(() => 0n)]);
      return { ...meta, allowlisted: info.allowlisted, status: Number(info.status), snapshot: info.snapshot, claimedTotal: info.claimedTotal, balance };
    }),
  );

  return {
    address, owner, profile: profileOf(profile), factory, executed, stage: Number(stage), recordedStage: Number(recordedStage),
    lastCheckIn: Number(lastCheckIn), deadline: Number(deadline),
    timings: {
      checkInInterval: Number(timings.checkInInterval), warningWindow: Number(timings.warningWindow),
      gracePeriod: Number(timings.gracePeriod), challengePeriod: Number(timings.challengePeriod),
    },
    bounds: { minInterval: Number(bounds.minInterval), minWarning: Number(bounds.minWarning), minGrace: Number(bounds.minGrace), minChallenge: Number(bounds.minChallenge) },
    beneficiaries: ben.accounts.map((a, i) => ({ address: a, bps: Number(ben.shares[i] ?? 0n) })),
    guardians: [...guardians], threshold: Number(threshold), reviewRound, approvals: Number(approvals), quorumReachedAt: Number(quorum),
    guardianConfigValid: configValid, ethBalance, ethSnapshot, ethClaimedTotal, tokens,
    blockTimestamp: block ? block.timestamp : Math.floor(Date.now() / 1000),
    fetchedAtMs: Date.now(),
  };
}

export interface ClaimStatus {
  ethEntitlement: bigint;
  ethClaimed: boolean;
  tokens: { address: string; entitlement: bigint; claimed: boolean }[];
}

/** What `viewer` can claim from an executed vault, from the stored snapshot (never from live balances). */
export async function readClaimStatus(provider: Provider, model: VaultModel, viewer: string): Promise<ClaimStatus> {
  const v = vaultAt(provider, model.address);
  const ZERO = "0x0000000000000000000000000000000000000000";
  const [ethEntitlement, ethClaimed] = await Promise.all([v.entitlement(ZERO, viewer), v.hasClaimed(ZERO, viewer)]);
  const tokens = await Promise.all(
    model.tokens.map(async (t) => {
      const [entitlement, claimed] = await Promise.all([v.entitlement(t.address, viewer), v.hasClaimed(t.address, viewer)]);
      return { address: t.address, entitlement, claimed };
    }),
  );
  return { ethEntitlement, ethClaimed, tokens };
}

// ---------------------------------------------------------------- factory verification

export interface VaultVerification {
  verified: boolean;
  factory: FactoryInfo | null;
}

/** A vault is only trusted if one of the configured factories created and registered it. */
export async function verifyVault(provider: Provider, address: string): Promise<VaultVerification> {
  for (const f of FACTORIES) {
    try {
      if (await factoryAt(provider, f.address).isVault(address)) return { verified: true, factory: f };
    } catch {
      /* factory unreachable: treat as not verified by this factory */
    }
  }
  return { verified: false, factory: null };
}

export interface FactoryModel {
  info: FactoryInfo;
  bounds: { minInterval: number; minWarning: number; minGrace: number; minChallenge: number };
  supportedTokens: TokenMeta[];
}

export async function readFactory(provider: Provider, info: FactoryInfo): Promise<FactoryModel> {
  const f = factoryAt(provider, info.address);
  const [bounds, tokens] = await Promise.all([f.bounds(), f.supportedTokens()]);
  return {
    info,
    bounds: { minInterval: Number(bounds.minInterval), minWarning: Number(bounds.minWarning), minGrace: Number(bounds.minGrace), minChallenge: Number(bounds.minChallenge) },
    supportedTokens: await Promise.all(tokens.map((t) => readTokenMeta(provider, t))),
  };
}

export async function vaultsOwnedBy(provider: Provider, owner: string): Promise<{ address: string; factory: FactoryInfo }[]> {
  const out: { address: string; factory: FactoryInfo }[] = [];
  for (const f of FACTORIES) {
    const list = await factoryAt(provider, f.address).vaultsOf(owner);
    for (const a of list) out.push({ address: a, factory: f });
  }
  return out;
}
