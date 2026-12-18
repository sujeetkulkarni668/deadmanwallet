import type { ReactNode } from "react";
import { useParams } from "react-router-dom";
import { isAddress } from "ethers";
import { DemoBanner, ErrorBlock, LoadingBlock, Notice, UnverifiedBanner } from "@/components/common/parts";
import type { FactoryInfo } from "@/contracts/config";
import type { VaultModel } from "@/contracts/vault";
import { useChainNow, useVault, useVaultVerification, useViewer, type Viewer } from "@/hooks/data";
import { describeStage, type StageInfo } from "@/utils/stage";
import { describeError } from "@/utils/errors";
import { useWallet } from "@/wallet/WalletContext";

export interface VaultCtx {
  model: VaultModel;
  viewer: Viewer;
  now: number;
  stageInfo: StageInfo;
  factory: FactoryInfo | null;
  /** True when state-changing actions must not be offered (unverified vault, no wallet, wrong network). */
  readOnly: boolean;
  refetch: () => void;
}

/** Loads one vault from the chain, verifies its factory, and renders the page only with real data. */
export function VaultFrame({ children }: { children: (ctx: VaultCtx) => ReactNode }) {
  const { address } = useParams<{ address: string }>();
  const wallet = useWallet();
  const vault = useVault(address);
  const verification = useVaultVerification(address);
  const model = vault.data;
  const viewer = useViewer(model);
  const now = useChainNow(model);

  if (!address || !isAddress(address)) return <ErrorBlock message="That is not a valid vault address." />;
  if (vault.isPending && !vault.isError) return <LoadingBlock />;
  if (vault.isError || !model) {
    return <ErrorBlock message={vault.error ? describeError(vault.error) : "No chain provider is available. Set VITE_RPC_URL or connect a wallet on the right network."} onRetry={() => void vault.refetch()} />;
  }

  const verified = verification.data?.verified === true;
  const stageInfo = describeStage({
    stage: model.stage, now, lastCheckIn: model.lastCheckIn, ...model.timings, quorumReachedAt: model.quorumReachedAt,
    approvals: model.approvals, threshold: model.threshold, guardianCount: model.guardians.length,
    guardianConfigValid: model.guardianConfigValid, beneficiaryCount: model.beneficiaries.length,
  });
  const readOnly = !verified || wallet.status !== "connected" || wallet.wrongNetwork;

  return (
    <>
      {verification.isSuccess && !verified && <UnverifiedBanner />}
      {verification.isPending && <Notice>Checking which factory created this vault…</Notice>}
      {model.profile === "DEMO" && <DemoBanner />}
      {children({ model, viewer, now, stageInfo, factory: verification.data?.factory ?? null, readOnly, refetch: () => void vault.refetch() })}
    </>
  );
}
