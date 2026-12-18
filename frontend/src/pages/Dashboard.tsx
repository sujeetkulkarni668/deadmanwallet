import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { isAddress } from "ethers";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorBlock, LoadingBlock, Notice, PageHeader, ProfileBadge, Section, Stat, StageBadge } from "@/components/common/parts";
import { useChainNow, useOwnedVaults, useVault } from "@/hooks/data";
import { formatDuration, formatUnitsStr, shortAddress } from "@/utils/format";
import { describeStage } from "@/utils/stage";
import { describeError } from "@/utils/errors";
import { useWallet } from "@/wallet/WalletContext";

function VaultCard({ address }: { address: string }) {
  const q = useVault(address);
  const now = useChainNow(q.data);
  if (q.isPending) return <LoadingBlock label="Reading vault…" />;
  if (q.isError || !q.data) return <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />;
  const m = q.data;
  const info = describeStage({ stage: m.stage, now, lastCheckIn: m.lastCheckIn, ...m.timings, quorumReachedAt: m.quorumReachedAt, approvals: m.approvals, threshold: m.threshold, guardianCount: m.guardians.length, guardianConfigValid: m.guardianConfigValid, beneficiaryCount: m.beneficiaries.length });
  const remaining = m.deadline - now;
  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/vault/${m.address}`} className="font-mono text-primary hover:underline">{shortAddress(m.address, 8, 6)}</Link>
          <div className="flex gap-2"><ProfileBadge profile={m.profile} /><StageBadge stage={m.stage} severity={info.severity} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Next check-in" value={m.executed ? "—" : remaining > 0 ? formatDuration(remaining) : "Overdue"} hint={m.executed ? "Executed" : remaining > 0 ? "until the deadline" : `by ${formatDuration(-remaining)}`} />
          <Stat label="ETH in vault" value={`${formatUnitsStr(m.ethBalance, 18)} ETH`} />
          <Stat label="Beneficiaries" value={m.beneficiaries.length} />
          <Stat label="Guardians" value={m.guardians.length === 0 ? "None" : `${m.approvals}/${m.threshold} approved`} hint={m.guardians.length === 0 ? "No quorum possible" : `${m.guardians.length} guardians`} />
        </div>
        {info.ownerCanRecover && m.stage >= 1 && <Notice variant="warning" title="Action needed from the owner">{info.next}</Notice>}
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const wallet = useWallet();
  const owned = useOwnedVaults();
  const navigate = useNavigate();
  const [open, setOpen] = useState("");

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description="Everything here is read from the blockchain. If something cannot be read, it says so instead of showing zero." actions={<Button asChild><Link to="/create">Create vault</Link></Button>} />

      {wallet.status !== "connected" && <Notice variant="info" title="Connect your wallet">Connect to see the vaults you own. You can still open any vault by address below.</Notice>}

      {wallet.status === "connected" && (
        <Section title="Your vaults">
          {owned.isPending && <LoadingBlock label="Looking up your vaults…" />}
          {owned.isError && <ErrorBlock message={describeError(owned.error)} onRetry={() => void owned.refetch()} />}
          {owned.data && owned.data.length === 0 && <EmptyState title="No vaults yet" action={<Button asChild><Link to="/create">Create your first vault</Link></Button>}>Vaults you create from this wallet appear here.</EmptyState>}
          <div className="space-y-4">{owned.data?.map((v) => <VaultCard key={v.address} address={v.address} />)}</div>
        </Section>
      )}

      <Section title="Open a vault by address" description="For guardians and beneficiaries, or to inspect any vault. Unrecognised vaults are clearly marked and cannot be acted on from here.">
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); if (isAddress(open)) navigate(`/vault/${open}`); }}>
          <div className="flex-1 space-y-1.5"><Label htmlFor="open-vault">Vault address</Label><Input id="open-vault" placeholder="0x…" value={open} onChange={(e) => setOpen(e.target.value.trim())} aria-invalid={open !== "" && !isAddress(open)} /></div>
          <Button type="submit" disabled={!isAddress(open)}>Open</Button>
        </form>
      </Section>
    </div>
  );
}
