import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAddress, isAddress, parseEther } from "ethers";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, ErrorBlock, LoadingBlock, Notice, PageHeader, Row, Section, StageBadge, Stat, TxLink } from "@/components/common/parts";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { fetchVault, fetchVaultEvents, getReadProvider, walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { bpsToPercent, formatDateTime, formatDuration, formatUnitsStr, sameAddress } from "@/utils/format";
import { STAGE, describeStage } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

export default function MyVault() {
  const { id } = useParams<{ id: string }>();
  const vaultId = id && /^\d+$/.test(id) ? BigInt(id) : null;
  const wallet = useWallet();
  const qc = useQueryClient();
  const provider = getReadProvider(wallet.browserProvider);

  const q = useQuery({
    queryKey: ["simple-vault", id],
    enabled: Boolean(vaultId && provider && CONTRACT_ADDRESS),
    queryFn: () => fetchVault(provider!, vaultId!),
    refetchInterval: 5_000,
  });

  const eventsQ = useQuery({
    queryKey: ["simple-events", id],
    enabled: Boolean(vaultId && provider && CONTRACT_ADDRESS),
    queryFn: () => fetchVaultEvents(provider!, vaultId!),
    refetchInterval: 8_000,
  });

  const [busy, setBusy] = useState(false);
  const [txMsg, setTxMsg] = useState<{ kind: "info" | "destructive"; text: string; hash?: string } | null>(null);
  const [ethIn, setEthIn] = useState("");
  const [ethOut, setEthOut] = useState("");

  const [benRows, setBenRows] = useState<{ address: string; percent: string }[]>([]);
  const [guardList, setGuardList] = useState<string[]>([]);
  const [threshold, setThreshold] = useState("2");
  const [dirtyBen, setDirtyBen] = useState(false);
  const [dirtyGuard, setDirtyGuard] = useState(false);

  const v = q.data;

  useEffect(() => {
    if (!v) return;
    if (!dirtyBen) setBenRows(v.beneficiaries.map((b) => ({ address: b.address, percent: String(b.bps / 100) })));
    if (!dirtyGuard) {
      setGuardList(v.guardians.map((g) => g.address));
      setThreshold(String(v.threshold || 2));
    }
  }, [v, dirtyBen, dirtyGuard]);

  if (!vaultId) return <ErrorBlock message="Invalid vault ID." />;
  if (q.isPending) return <LoadingBlock label="Reading vault from blockchain…" />;
  if (q.isError || !v) return <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />;

  const now = Math.floor(Date.now() / 1000);
  const deadline = v.lastCheckIn + v.checkInInterval;
  const remaining = deadline - now;
  const isOwner = Boolean(wallet.address && sameAddress(wallet.address, v.owner));
  const guardianEntry = wallet.address ? v.guardians.find((g) => sameAddress(g.address, wallet.address!)) : undefined;
  const isBeneficiary = Boolean(wallet.address && v.beneficiaries.some((b) => sameAddress(b.address, wallet.address!)));
  const benShare = wallet.address ? v.beneficiaries.find((b) => sameAddress(b.address, wallet.address!))?.bps ?? 0 : 0;
  const canConfig = isOwner && !wallet.wrongNetwork && (v.stage === STAGE.ACTIVE || v.stage === STAGE.WARNING);

  const stageInfo = describeStage({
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

  const runTx = async (label: string, fn: () => Promise<{ hash: string; wait: (c?: number) => Promise<unknown> }>, onDone?: () => void) => {
    setTxMsg(null);
    setBusy(true);
    try {
      const tx = await fn();
      setTxMsg({ kind: "info", text: `${label} submitted to MetaMask. Waiting for Sepolia confirmation…`, hash: tx.hash });
      await tx.wait(1);
      onDone?.();
      await qc.invalidateQueries({ queryKey: ["simple-vault", id] });
      await qc.invalidateQueries({ queryKey: ["simple-events", id] });
      setTxMsg({ kind: "info", text: `${label} confirmed on Sepolia.`, hash: tx.hash });
    } catch (err) {
      setTxMsg({ kind: "destructive", text: describeError(err) });
    } finally {
      setBusy(false);
    }
  };

  const saveBeneficiaries = () => {
    const addrs = benRows.map((r) => getAddress(r.address.trim()));
    const bps = benRows.map((r) => Math.round(Number(r.percent) * 100));
    void runTx("Beneficiaries updated", async () => walletContract(await wallet.getSigner()).setBeneficiaries(vaultId, addrs, bps), () => setDirtyBen(false));
  };

  const saveGuardians = () => {
    const addrs = guardList.map((g) => getAddress(g.trim()));
    const t = addrs.length === 0 ? 0 : Number(threshold);
    void runTx("Guardians updated", async () => walletContract(await wallet.getSigner()).setGuardians(vaultId, addrs, t), () => setDirtyGuard(false));
  };

  const totalPct = benRows.reduce((acc, r) => acc + (Number(r.percent) || 0), 0);
  const benValid = benRows.length === 0 || (benRows.every((r) => isAddress(r.address.trim()) && Number(r.percent) > 0) && Math.round(totalPct * 100) === 10_000);
  const guardValid = guardList.length === 0 || (guardList.length >= 2 && guardList.length <= 7 && guardList.every((g) => isAddress(g.trim())) && Number(threshold) >= 2 && Number(threshold) <= guardList.length);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Vault #${v.vaultId.toString()}`}
        description={<span>Owner: <AddressLink address={v.owner} full /></span>}
        actions={<StageBadge stage={v.stage} severity={stageInfo.severity} />}
      />

      {txMsg && (
        <Notice variant={txMsg.kind}>
          <span className="flex flex-wrap items-center gap-2">
            <span>{txMsg.text}</span>
            {txMsg.hash && <TxLink hash={txMsg.hash} />}
          </span>
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="ETH balance" value={`${formatUnitsStr(v.ethBalance, 18)} ETH`} />
        <Stat label="Next deadline" value={v.executed ? "—" : remaining > 0 ? formatDuration(remaining) : "Passed"} hint={formatDateTime(deadline)} />
        <Stat label="Guardians" value={v.guardians.length === 0 ? "None" : `${v.approvals}/${v.threshold} approved`} hint={`Round ${v.reviewRound.toString()}`} />
        <Stat label="Beneficiaries" value={v.beneficiaries.length} />
      </div>

      <Section title={`Lifecycle Actions (${stageInfo.title})`} description={stageInfo.next}>
        <div className="flex flex-wrap gap-2">
          {isOwner && !v.executed && (
            <Button disabled={busy} onClick={() => void runTx("Check-in", async () => walletContract(await wallet.getSigner()).checkIn(vaultId))}>
              Check in
            </Button>
          )}
          {isOwner && !v.executed && v.stage >= STAGE.GUARDIAN_REVIEW && (
            <Button variant="outline" disabled={busy} onClick={() => void runTx("Inheritance cancelled", async () => walletContract(await wallet.getSigner()).cancelInheritance(vaultId))}>
              Cancel inheritance
            </Button>
          )}
          {guardianEntry && !guardianEntry.approved && v.stage === STAGE.GUARDIAN_REVIEW && (
            <Button variant="destructive" disabled={busy} onClick={() => void runTx("Guardian approval", async () => walletContract(await wallet.getSigner()).approve(vaultId))}>
              Approve review (Guardian)
            </Button>
          )}
          {v.stage === STAGE.CLAIMABLE && !v.executed && wallet.status === "connected" && (
            <Button variant="destructive" disabled={busy} onClick={() => void runTx("Vault finalized", async () => walletContract(await wallet.getSigner()).finalize(vaultId))}>
              Finalize vault
            </Button>
          )}
          {v.executed && isBeneficiary && (
            <Button disabled={busy} onClick={() => void runTx("Claimed ETH", async () => walletContract(await wallet.getSigner()).claim(vaultId))}>
              Claim ETH ({bpsToPercent(benShare)})
            </Button>
          )}
        </div>
      </Section>

      {!v.executed && wallet.status === "connected" && (
        <Section title="ETH Deposit & Withdrawal">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dep-eth">Deposit ETH</Label>
              <Input id="dep-eth" placeholder="0.5" value={ethIn} onChange={(e) => setEthIn(e.target.value)} />
              <Button disabled={busy || !ethIn || Number(ethIn) <= 0} onClick={() => void runTx("Deposit ETH", async () => walletContract(await wallet.getSigner()).deposit(vaultId, { value: parseEther(ethIn) }), () => setEthIn(""))}>
                Deposit ETH
              </Button>
            </div>
            {isOwner && (
              <div className="space-y-2">
                <Label htmlFor="wd-eth">Withdraw ETH (Owner)</Label>
                <Input id="wd-eth" placeholder="0.5" value={ethOut} onChange={(e) => setEthOut(e.target.value)} />
                <Button variant="outline" disabled={busy || !ethOut || Number(ethOut) <= 0} onClick={() => void runTx("Withdraw ETH", async () => walletContract(await wallet.getSigner()).withdraw(vaultId, parseEther(ethOut)), () => setEthOut(""))}>
                  Withdraw ETH
                </Button>
              </div>
            )}
          </div>
        </Section>
      )}

      <Section title="Beneficiaries" description="Percentages must total 100%. Editable while Active or Warning.">
        <div className="space-y-2">
          {benRows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
              <div><Label htmlFor={`b-a-${i}`}>Address</Label><Input id={`b-a-${i}`} className="font-mono" value={r.address} disabled={!canConfig} onChange={(e) => { setDirtyBen(true); setBenRows((x) => x.map((row, j) => (j === i ? { ...row, address: e.target.value } : row))); }} /></div>
              <div><Label htmlFor={`b-p-${i}`}>Percent (%)</Label><Input id={`b-p-${i}`} value={r.percent} disabled={!canConfig} onChange={(e) => { setDirtyBen(true); setBenRows((x) => x.map((row, j) => (j === i ? { ...row, percent: e.target.value } : row))); }} /></div>
              {canConfig && <Button variant="ghost" size="icon" onClick={() => { setDirtyBen(true); setBenRows((x) => x.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          ))}
        </div>
        {canConfig && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setDirtyBen(true); setBenRows((x) => [...x, { address: "", percent: "" }]); }}><Plus className="h-4 w-4" /> Add beneficiary</Button>
            <Button disabled={busy || !dirtyBen || !benValid} onClick={saveBeneficiaries}>Save beneficiaries</Button>
          </div>
        )}
      </Section>

      <Section title="Guardians" description="2–7 guardians. Guardians can only vote Approve during Guardian Review.">
        <div className="space-y-2">
          {guardList.map((g, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
              <div><Label htmlFor={`g-${i}`}>Guardian {i + 1}</Label><Input id={`g-${i}`} className="font-mono" value={g} disabled={!canConfig} onChange={(e) => { setDirtyGuard(true); setGuardList((x) => x.map((val, j) => (j === i ? e.target.value : val))); }} /></div>
              <div className="pb-2 text-sm text-muted-foreground">{v.guardians[i]?.approved ? "Approved ✓" : "Pending"}</div>
              {canConfig && <Button variant="ghost" size="icon" onClick={() => { setDirtyGuard(true); setGuardList((x) => x.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          ))}
        </div>
        {canConfig && (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Button variant="outline" onClick={() => { setDirtyGuard(true); setGuardList((x) => [...x, ""]); }}><Plus className="h-4 w-4" /> Add guardian</Button>
            <div className="w-36"><Label htmlFor="thresh">Threshold</Label><Input id="thresh" value={threshold} onChange={(e) => { setDirtyGuard(true); setThreshold(e.target.value); }} /></div>
            <Button disabled={busy || !dirtyGuard || !guardValid} onClick={saveGuardians}>Save guardians</Button>
          </div>
        )}
      </Section>

      <Section title="On-chain Event History">
        {eventsQ.isPending && <p className="text-sm text-muted-foreground">Loading events…</p>}
        {eventsQ.data && eventsQ.data.length === 0 && <p className="text-sm text-muted-foreground">No events yet.</p>}
        <ul className="divide-y divide-border text-sm">
          {eventsQ.data?.map((e, idx) => (
            <li key={`${e.txHash}-${idx}`} className="flex items-center justify-between py-2">
              <Row label={e.name}>{`block ${e.blockNumber}`}</Row>
              <TxLink hash={e.txHash} />
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
