import { Contract, Interface, JsonRpcProvider, type ContractRunner, type Provider } from "ethers";
import { CHAIN_ID, CONTRACT_ADDRESS, RPC_URL } from "./config";
import { DEAD_MANS_WALLET_ABI } from "./simpleAbi";

export interface SimpleVault {
  vaultId: bigint;
  owner: string;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  challengePeriod: number;
  lastCheckIn: number;
  quorumReachedAt: number;
  reviewRound: bigint;
  threshold: number;
  approvals: number;
  executed: boolean;
  ethBalance: bigint;
  ethSnapshot: bigint;
  stage: number;
  beneficiaries: { address: string; bps: number }[];
  guardians: { address: string; approved: boolean }[];
}

export interface SimpleEvent {
  name: string;
  txHash: string;
  blockNumber: number;
  summary: string;
}

let sharedProvider: JsonRpcProvider | null = null;

export function getReadProvider(walletProvider?: Provider | null): Provider | null {
  if (RPC_URL) {
    sharedProvider ??= new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, batchMaxCount: 1 });
    return sharedProvider;
  }
  return walletProvider ?? null;
}

interface TxResp {
  wait(c?: number): Promise<{ logs: { topics: readonly string[]; data: string }[] }>;
}

export interface DeadMansWalletContract {
  getVaultsOf(owner: string): Promise<bigint[]>;
  getVault(vaultId: bigint): Promise<{
    owner: string;
    checkInInterval: bigint;
    warningWindow: bigint;
    gracePeriod: bigint;
    challengePeriod: bigint;
    lastCheckIn: bigint;
    quorumReachedAt: bigint;
    reviewRound: bigint;
    threshold: bigint;
    approvals: bigint;
    executed: boolean;
    ethBalance: bigint;
    ethSnapshot: bigint;
    stage: bigint;
  }>;
  getBeneficiaries(vaultId: bigint): Promise<{ addrs: string[]; shares: bigint[] }>;
  getGuardians(vaultId: bigint): Promise<{ members: string[]; approved: boolean[] }>;
  createVault(i: bigint, w: bigint, g: bigint, c: bigint): Promise<TxResp>;
  deposit(vaultId: bigint, opts: { value: bigint }): Promise<TxResp>;
  withdraw(vaultId: bigint, amount: bigint): Promise<TxResp>;
  setBeneficiaries(vaultId: bigint, addrs: string[], bps: number[]): Promise<TxResp>;
  setGuardians(vaultId: bigint, members: string[], threshold: number): Promise<TxResp>;
  checkIn(vaultId: bigint): Promise<TxResp>;
  cancelInheritance(vaultId: bigint): Promise<TxResp>;
  approve(vaultId: bigint): Promise<TxResp>;
  finalize(vaultId: bigint): Promise<TxResp>;
  claim(vaultId: bigint): Promise<TxResp>;
}

export function walletContract(runner: ContractRunner): DeadMansWalletContract {
  return new Contract(CONTRACT_ADDRESS, DEAD_MANS_WALLET_ABI, runner) as unknown as DeadMansWalletContract;
}

export async function fetchVault(provider: Provider, vaultId: bigint): Promise<SimpleVault> {
  const c = walletContract(provider);
  const [v, ben, guard] = await Promise.all([
    c.getVault(vaultId),
    c.getBeneficiaries(vaultId),
    c.getGuardians(vaultId),
  ]);
  return {
    vaultId,
    owner: v.owner,
    checkInInterval: Number(v.checkInInterval),
    warningWindow: Number(v.warningWindow),
    gracePeriod: Number(v.gracePeriod),
    challengePeriod: Number(v.challengePeriod),
    lastCheckIn: Number(v.lastCheckIn),
    quorumReachedAt: Number(v.quorumReachedAt),
    reviewRound: v.reviewRound,
    threshold: Number(v.threshold),
    approvals: Number(v.approvals),
    executed: Boolean(v.executed),
    ethBalance: v.ethBalance,
    ethSnapshot: v.ethSnapshot,
    stage: Number(v.stage),
    beneficiaries: (ben.addrs as string[]).map((a, i) => ({ address: a, bps: Number(ben.shares[i] ?? 0) })),
    guardians: (guard.members as string[]).map((a, i) => ({ address: a, approved: Boolean(guard.approved[i]) })),
  };
}

export async function fetchVaultEvents(provider: Provider, vaultId: bigint): Promise<SimpleEvent[]> {
  const iface = new Interface(DEAD_MANS_WALLET_ABI);
  const head = await provider.getBlockNumber();
  const fromBlock = Math.max(0, head - 5000);
  const logs = await provider.getLogs({ address: CONTRACT_ADDRESS, fromBlock, toBlock: head });
  const out: SimpleEvent[] = [];
  for (const log of logs) {
    try {
      const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
      if (!parsed || parsed.args.vaultId !== vaultId) continue;
      out.push({
        name: parsed.name,
        txHash: log.transactionHash,
        blockNumber: log.blockNumber,
        summary: `${parsed.name} (block ${log.blockNumber})`,
      });
    } catch {
      /* ignore unrelated */
    }
  }
  return out.reverse();
}
