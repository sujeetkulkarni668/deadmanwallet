import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Interface, JsonRpcProvider, isAddress, type Provider } from "ethers";
import { CHAIN_ID, FACTORIES, RPC_URL, type FactoryInfo } from "@/contracts/config";
import { VAULT_ABI } from "@/contracts/abi.generated";
import { readClaimStatus, readFactory, readVault, vaultAt, verifyVault, vaultsOwnedBy, type VaultModel } from "@/contracts/vault";
import { api } from "@/services/api";
import type { HistoryEvent } from "@/utils/events";
import { sameAddress } from "@/utils/format";
import { useWallet } from "@/wallet/WalletContext";

let sharedRpc: JsonRpcProvider | null = null;

/** Provider for reading the chain. Uses the configured RPC; otherwise the wallet's provider on the right network. */
export function useReadProvider(): Provider | null {
  const { browserProvider, chainId } = useWallet();
  return useMemo(() => {
    if (RPC_URL) {
      sharedRpc ??= new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, batchMaxCount: 1 });
      return sharedRpc;
    }
    return browserProvider && chainId === CHAIN_ID ? browserProvider : null;
  }, [browserProvider, chainId]);
}

const validAddress = (a: string | undefined): a is string => Boolean(a && isAddress(a));

/** Authoritative vault state, straight from the chain. Refreshes every 15 s and whenever the vault emits an event. */
export function useVault(address: string | undefined) {
  const provider = useReadProvider();
  const qc = useQueryClient();
  const enabled = Boolean(provider && validAddress(address));

  useEffect(() => {
    if (!provider || !validAddress(address)) return;
    const refresh = () => void qc.invalidateQueries({ queryKey: ["vault", address] });
    void provider.on({ address }, refresh);
    return () => { void provider.off({ address }, refresh); };
  }, [provider, address, qc]);

  return useQuery({
    queryKey: ["vault", address],
    enabled,
    queryFn: () => readVault(provider!, address!),
    refetchInterval: 15_000,
  });
}

export function useVaultVerification(address: string | undefined) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["verify", address],
    enabled: Boolean(provider && validAddress(address)),
    queryFn: () => verifyVault(provider!, address!),
    staleTime: 60_000,
  });
}

export function useFactory(info: FactoryInfo | null | undefined) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["factory", info?.address],
    enabled: Boolean(provider && info),
    queryFn: () => readFactory(provider!, info!),
    staleTime: 5 * 60_000,
  });
}

export function useOwnedVaults() {
  const provider = useReadProvider();
  const { address } = useWallet();
  return useQuery({
    queryKey: ["owned-vaults", address],
    enabled: Boolean(provider && address && FACTORIES.length),
    queryFn: () => vaultsOwnedBy(provider!, address!),
  });
}

/** Chain time in seconds: the latest block timestamp at fetch time, advanced by the local clock since then. */
export function useChainNow(m: Pick<VaultModel, "blockTimestamp" | "fetchedAtMs"> | undefined): number {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!m) return Math.floor(Date.now() / 1000);
  return m.blockTimestamp + Math.floor((Date.now() - m.fetchedAtMs) / 1000);
}

export interface Viewer {
  address: string | null;
  isOwner: boolean;
  isGuardian: boolean;
  isBeneficiary: boolean;
}

export function useViewer(model: VaultModel | undefined): Viewer {
  const { address } = useWallet();
  return useMemo(() => {
    if (!address || !model) return { address, isOwner: false, isGuardian: false, isBeneficiary: false };
    return {
      address,
      isOwner: sameAddress(address, model.owner),
      isGuardian: model.guardians.some((g) => sameAddress(g, address)),
      isBeneficiary: model.beneficiaries.some((b) => sameAddress(b.address, address)),
    };
  }, [address, model]);
}

export function useClaimStatus(model: VaultModel | undefined, viewer: string | null) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["claims", model?.address, viewer, model?.executed],
    enabled: Boolean(provider && model?.executed && viewer),
    queryFn: () => readClaimStatus(provider!, model!, viewer!),
    refetchInterval: 20_000,
  });
}

export interface EventsResult {
  events: HistoryEvent[];
  source: "backend" | "chain";
  note: string | null;
}

/**
 * History: indexed events from the backend, or, if it is unavailable, events read directly from the chain
 * (recent blocks only, because public RPC endpoints limit log queries).
 */
export function useVaultEvents(address: string | undefined) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["events", address],
    enabled: Boolean(validAddress(address)),
    refetchInterval: 30_000,
    queryFn: async (): Promise<EventsResult> => {
      try {
        const res = await api.vaultEvents(address!, undefined, 100);
        return {
          source: "backend",
          note: null,
          events: res.events.map((e) => ({
            name: e.name, args: e.args, txHash: e.txHash, logIndex: e.logIndex,
            blockNumber: Number(e.blockNumber), timestamp: Math.floor(Date.parse(e.timestamp) / 1000),
          })),
        };
      } catch {
        if (!provider) throw new Error("No way to read history: the service and the chain provider are both unavailable.");
        const head = await provider.getBlockNumber();
        const from = Math.max(0, head - 40_000);
        const logs = await provider.getLogs({ address, fromBlock: from, toBlock: head });
        const iface = new Interface(VAULT_ABI);
        const out: HistoryEvent[] = [];
        for (const log of logs) {
          const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
          if (!parsed) continue;
          const args = Object.fromEntries(parsed.fragment.inputs.map((inp, i) => [inp.name, jsonSafe(parsed.args[i])]));
          out.push({ name: parsed.name, args, txHash: log.transactionHash, logIndex: log.index, blockNumber: log.blockNumber, timestamp: null });
        }
        out.reverse();
        return { source: "chain", events: out, note: `The history service is unavailable. Showing events from the last ${head - from} blocks, read directly from the chain.` };
      }
    },
  });
}

function jsonSafe(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (v && typeof v === "object" && "toArray" in v) return (v as { toArray(): unknown[] }).toArray().map(jsonSafe);
  return v;
}

/** Entitlement and claimed flag for every beneficiary, from the stored snapshot. Only meaningful once executed. */
export function useAllClaims(model: VaultModel | undefined) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["all-claims", model?.address, model?.executed],
    enabled: Boolean(provider && model?.executed),
    queryFn: async () => {
      const rows = await Promise.all(model!.beneficiaries.map(async (b) => [b.address.toLowerCase(), await readClaimStatus(provider!, model!, b.address)] as const));
      return new Map(rows);
    },
    refetchInterval: 20_000,
  });
}

/** Which guardians have approved in the CURRENT review round (votes from earlier rounds never count). */
export function useGuardianApprovals(model: VaultModel | undefined) {
  const provider = useReadProvider();
  return useQuery({
    queryKey: ["guardian-approvals", model?.address, model?.reviewRound?.toString(), model?.guardians.join(",")],
    enabled: Boolean(provider && model && model.guardians.length > 0),
    queryFn: async () => {
      const v = vaultAt(provider!, model!.address);
      const rows = await Promise.all(model!.guardians.map(async (g) => [g.toLowerCase(), await v.hasApproved(model!.reviewRound, g)] as const));
      return new Map(rows);
    },
    refetchInterval: 15_000,
  });
}
