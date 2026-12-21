import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorBlock, LoadingBlock, Notice, PageHeader, Section, StageBadge, Stat } from "@/components/common/parts";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { fetchVault, getReadProvider, walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { formatDuration, formatUnitsStr } from "@/utils/format";
import { describeStage } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

function VaultCard({ vaultId }: { vaultId: bigint }) {
  const { browserProvider } = useWallet();
  const provider = getReadProvider(browserProvider);
  const q = useQuery({
    queryKey: ["simple-vault", vaultId.toString()],
    enabled: Boolean(provider && CONTRACT_ADDRESS),
    queryFn: () => fetchVault(provider!, vaultId),
    refetchInterval: 10_000,
  });

  if (q.isPending) return <LoadingBlock label={`Loading Vault #${vaultId.toString()}…`} />;
  if (q.isError || !q.data) return <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />;

  const v = q.data;
  const now = Math.floor(Date.now() / 1000);
  const deadline = v.lastCheckIn + v.checkInInterval;
  const remaining = deadline - now;
  const info = describeStage({
    stage: v.stage,
    now,
    lastCheckIn: v.lastCheckIn,
    checkInInterval: v.checkInInterval,
    warningWindow: v.warningWindow,
    gracePeriod: v.gracePeriod,
    challengePeriod: v.challengePeriod,
    quorumReachedAt: v.quorumReachedAt,
    approvals: v.approvals,
    threshold: v.threshold,
    guardianCount: v.guardians.length,
    guardianConfigValid: v.guardians.length >= 2 && v.threshold >= 2,
    beneficiaryCount: v.beneficiaries.length,
  });

  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/vault/${v.vaultId.toString()}`} className="font-mono text-lg font-semibold text-primary hover:underline">
            Vault #{v.vaultId.toString()}
          </Link>
          <StageBadge stage={v.stage} severity={info.severity} />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Next check-in" value={v.executed ? "—" : remaining > 0 ? formatDuration(remaining) : "Overdue"} />
          <Stat label="ETH in vault" value={`${formatUnitsStr(v.ethBalance, 18)} ETH`} />
          <Stat label="Beneficiaries" value={v.beneficiaries.length} />
          <Stat label="Guardians" value={v.guardians.length === 0 ? "None" : `${v.approvals}/${v.threshold} approved`} />
        </div>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const wallet = useWallet();
  const provider = getReadProvider(wallet.browserProvider);
  const navigate = useNavigate();
  const [openId, setOpenId] = useState("");

  const owned = useQuery({
    queryKey: ["simple-owned", wallet.address, CONTRACT_ADDRESS],
    enabled: Boolean(provider && wallet.address && CONTRACT_ADDRESS),
    queryFn: async () => (await walletContract(provider!).getVaultsOf(wallet.address!)) as bigint[],
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Read live from DeadMansWallet.sol on-chain."
        actions={<Button asChild><Link to="/create">Create vault</Link></Button>}
      />

      {wallet.status !== "connected" && <Notice variant="info" title="Connect your wallet">Connect MetaMask to see your vaults, or open any Vault ID below (for guardians/beneficiaries).</Notice>}

      {wallet.status === "connected" && (
        <Section title="Your vaults">
          {owned.isPending && <LoadingBlock label="Reading your vaults…" />}
          {owned.isError && <ErrorBlock message={describeError(owned.error)} onRetry={() => void owned.refetch()} />}
          {owned.data && owned.data.length === 0 && (
            <EmptyState title="No vaults yet" action={<Button asChild><Link to="/create">Create your first vault</Link></Button>}>
              Vaults created from this wallet appear here.
            </EmptyState>
          )}
          <div className="space-y-4">{owned.data?.map((id) => <VaultCard key={id.toString()} vaultId={id} />)}</div>
        </Section>
      )}

      <Section title="Open a vault by ID" description="For guardians (to vote) and beneficiaries (to claim).">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d+$/.test(openId.trim()) && Number(openId.trim()) > 0) navigate(`/vault/${openId.trim()}`);
          }}
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="open-vault">Vault ID</Label>
            <Input id="open-vault" inputMode="numeric" placeholder="1" value={openId} onChange={(e) => setOpenId(e.target.value)} />
          </div>
          <Button type="submit" disabled={!/^\d+$/.test(openId.trim()) || Number(openId.trim()) <= 0}>Open</Button>
        </form>
      </Section>
    </div>
  );
}
