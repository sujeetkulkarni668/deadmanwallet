import { Contract, Interface, JsonRpcProvider, type ContractRunner, type Log, type Provider } from "ethers";
import { CHAIN_ID, CONTRACT_ADDRESS, DEPLOY_BLOCK, RPC_URL } from "./config";
import { DEAD_MANS_WALLET_ABI } from "./simpleAbi";

export interface SimpleVault {
  vaultId: bigint;
  owner: string;
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  lastCheckIn: number;
  executed: boolean;
  ethBalance: bigint;
  ethSnapshot: bigint;
  stage: number;
  beneficiaries: { address: string; name: string; bps: number }[];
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

export interface TxResp {
  hash: string;
  wait(c?: number): Promise<{ hash: string; logs: { topics: readonly string[]; data: string }[] }>;
}

export interface DeadMansWalletContract {
  getVaultsOf(owner: string): Promise<bigint[]>;
  getVaultsForBeneficiary(beneficiary: string): Promise<bigint[]>;
  hasClaimed(vaultId: bigint, beneficiary: string): Promise<boolean>;
  claimableAmount(vaultId: bigint, beneficiary: string): Promise<bigint>;
  getVault(vaultId: bigint): Promise<{
    owner: string;
    checkInInterval: bigint;
    warningWindow: bigint;
    gracePeriod: bigint;
    lastCheckIn: bigint;
    executed: boolean;
    ethBalance: bigint;
    ethSnapshot: bigint;
    stage: bigint;
  }>;
  getBeneficiaries(vaultId: bigint): Promise<{ addrs: string[]; names: string[]; shares: bigint[] }>;
  createVault(
    i: bigint,
    w: bigint,
    g: bigint,
    beneficiaries: string[],
    names: string[],
    bps: number[],
    opts?: { value: bigint },
  ): Promise<TxResp>;
  deposit(vaultId: bigint, opts: { value: bigint }): Promise<TxResp>;
  withdraw(vaultId: bigint, amount: bigint): Promise<TxResp>;
  setBeneficiaries(vaultId: bigint, addrs: string[], names: string[], bps: number[]): Promise<TxResp>;
  checkIn(vaultId: bigint): Promise<TxResp>;
  claim(vaultId: bigint): Promise<TxResp>;
}

export function walletContract(runner: ContractRunner): DeadMansWalletContract {
  return new Contract(CONTRACT_ADDRESS, DEAD_MANS_WALLET_ABI, runner) as unknown as DeadMansWalletContract;
}

export async function fetchVault(provider: Provider, vaultId: bigint): Promise<SimpleVault> {
  const c = walletContract(provider);
  const [v, ben] = await Promise.all([
    c.getVault(vaultId),
    c.getBeneficiaries(vaultId),
  ]);
  return {
    vaultId,
    owner: v.owner,
    checkInInterval: Number(v.checkInInterval),
    warningWindow: Number(v.warningWindow),
    gracePeriod: Number(v.gracePeriod),
    lastCheckIn: Number(v.lastCheckIn),
    executed: Boolean(v.executed),
    ethBalance: v.ethBalance,
    ethSnapshot: v.ethSnapshot,
    stage: Number(v.stage),
    beneficiaries: (ben.addrs as string[]).map((a, i) => ({
      address: a,
      name: (ben.names?.[i] as string | undefined) ?? "",
      bps: Number(ben.shares[i] ?? 0),
    })),
  };
}

export async function fetchVaultEvents(provider: Provider, vaultId: bigint): Promise<SimpleEvent[]> {
  const iface = new Interface(DEAD_MANS_WALLET_ABI);
  const head = await provider.getBlockNumber();
  const floor = Math.max(DEPLOY_BLOCK, head - 99);
  const chunks: Promise<Log[]>[] = [];
  for (let from = floor; from <= head; from += 10) {
    const to = Math.min(from + 9, head);
    chunks.push(provider.getLogs({ address: CONTRACT_ADDRESS, fromBlock: from, toBlock: to }).catch(() => []));
  }
  const logs = (await Promise.all(chunks)).flat();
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
