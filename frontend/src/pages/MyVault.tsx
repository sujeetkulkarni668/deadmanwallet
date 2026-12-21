import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAddress, isAddress, parseEther } from "ethers";
import { Copy, Check, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, ErrorBlock, LoadingBlock, Notice, PageHeader, Row, Section, StageBadge, StageProgress, Stat, TxLink, useNow } from "@/components/common/parts";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { fetchVault, fetchVaultEvents, getReadProvider, walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { bpsToPercent, formatDateTime, formatDuration, formatUnitsStr, sameAddress } from "@/utils/format";
import { STAGE, describeStage } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

export default function MyVault() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const justCreated = searchParams.get("created") === "1";
  const createdTx = searchParams.get("tx");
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
  const [copied, setCopied] = useState(false);
  const [txMsg, setTxMsg] = useState<{ kind: "info" | "destructive"; text: string; hash?: string; area?: "lifecycle" | "funds" | "beneficiaries" } | null>(null);
  const [ethIn, setEthIn] = useState("");
  const [ethOut, setEthOut] = useState("");
  const [benRows, setBenRows] = useState<{ name: string; address: string; percent: string }[]>([]);
  const [dirtyBen, setDirtyBen] = useState(false);
  const now = useNow();

  const v = q.data;

  useEffect(() => {
    if (!v) return;
    if (!dirtyBen) setBenRows(v.beneficiaries.map((b) => ({ name: b.name, address: b.address, percent: String(b.bps / 100) })));
  }, [v, dirtyBen]);

  if (!vaultId) return <ErrorBlock message="Invalid vault ID." />;
  if (q.isPending) return <LoadingBlock label="Reading vault from Sepolia…" />;
  if (q.isError || !v) return <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />;

  const deadline = v.lastCheckIn + v.checkInInterval;
  const remaining = deadline - now;
  const isOwner = Boolean(wallet.address && sameAddress(wallet.address, v.owner));
  const isBeneficiary = Boolean(wallet.address && v.beneficiaries.some((b) => sameAddress(b.address, wallet.address!)));
  const benShare = wallet.address ? v.beneficiaries.find((b) => sameAddress(b.address, wallet.address!))?.bps ?? 0 : 0;
  const canConfig = isOwner && !wallet.wrongNetwork && (v.stage === STAGE.ACTIVE || v.stage === STAGE.WARNING);
  const claimUrl = `${window.location.origin}/claim/${v.vaultId.toString()}`;

  const stageInfo = describeStage({
    stage: v.stage,
    now,
    lastCheckIn: v.lastCheckIn,
    checkInInterval: v.checkInInterval,
    warningWindow: v.warningWindow,
    gracePeriod: v.gracePeriod,
    beneficiaryCount: v.beneficiaries.length,
  });

  const runTx = async (
    label: string,
    area: "lifecycle" | "funds" | "beneficiaries",
    fn: () => Promise<{ hash: string; wait: (c?: number) => Promise<unknown> }>,
    onDone?: () => void,
  ) => {
    setTxMsg(null);
    setBusy(true);
    try {
      const tx = await fn();
      setTxMsg({ kind: "info", area, text: `${label} submitted to MetaMask. Waiting for Sepolia confirmation…`, hash: tx.hash });
      await tx.wait(1);
      onDone?.();
      await qc.invalidateQueries({ queryKey: ["simple-vault", id] });
      await qc.invalidateQueries({ queryKey: ["simple-events", id] });
      await qc.invalidateQueries({ queryKey: ["claim-vault"] });
      setTxMsg({ kind: "info", area, text: `${label} confirmed on Sepolia.`, hash: tx.hash });
    } catch (err) {
      setTxMsg({ kind: "destructive", area, text: describeError(err) });
    } finally {
      setBusy(false);
    }
  };

  const saveBeneficiaries = () => {
    const addrs = benRows.map((r) => getAddress(r.address.trim()));
    const names = benRows.map((r) => r.name.trim());
    const bps = benRows.map((r) => Math.round(Number(r.percent) * 100));
    void runTx("Beneficiaries updated", "beneficiaries", async () => walletContract(await wallet.getSigner()).setBeneficiaries(vaultId, addrs, names, bps), () => setDirtyBen(false));
  };

  const totalPct = benRows.reduce((acc, r) => acc + (Number(r.percent) || 0), 0);
  const benValid =
    benRows.length >= 1 &&
    benRows.length <= 10 &&
    benRows.every((r) => isAddress(r.address.trim()) && Number(r.percent) > 0) &&
    Math.round(totalPct * 100) === 10_000;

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

      {justCreated && (
        <div className="rounded-lg border border-primary/40 bg-primary/10 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-primary">Vault #{v.vaultId.toString()} Created on Sepolia</div>
            <Button size="sm" variant="ghost" onClick={() => setSearchParams({})}>Dismiss</Button>
          </div>
          <p className="text-sm text-muted-foreground">Share this claim link with your beneficiaries so they can view and claim their share when unlocked:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-background/80 px-2.5 py-1 text-xs">{claimUrl}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(claimUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy claim link"}
            </Button>
            {createdTx && <TxLink hash={createdTx} label="Creation tx" />}
          </div>
        </div>
      )}

      <StageProgress stage={v.stage} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="ETH balance" value={`${formatUnitsStr(v.ethBalance, 18)} ETH`} />
        <Stat label="Next deadline" value={v.executed ? "—" : remaining > 0 ? formatDuration(remaining) : "Passed"} hint={formatDateTime(deadline)} />
        <Stat label="Beneficiaries" value={v.beneficiaries.length} />
      </div>

      <Section title={`Lifecycle Actions (${stageInfo.title})`} description={stageInfo.next}>
        <div className="flex flex-wrap items-center gap-2">
          {isOwner && !v.executed && (
            <Button disabled={busy} onClick={() => void runTx("Check-in", "lifecycle", async () => walletContract(await wallet.getSigner()).checkIn(vaultId))}>
              Check in
            </Button>
          )}
          {isBeneficiary && (v.stage === STAGE.CLAIMABLE || v.executed) && (
            <Button disabled={busy} onClick={() => void runTx("Claimed ETH", "lifecycle", async () => walletContract(await wallet.getSigner()).claim(vaultId))}>
              Claim ETH ({bpsToPercent(benShare)})
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              void navigator.clipboard.writeText(claimUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Claim link copied" : "Copy beneficiary claim link"}
          </Button>
        </div>
        {txMsg?.area === "lifecycle" && txMsg.hash && (
          <div className="mt-3 rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm">
            <div className="text-muted-foreground">{txMsg.text}</div>
            <div className="mt-1"><TxLink hash={txMsg.hash} label="View on Sepolia Etherscan" /></div>
          </div>
        )}
      </Section>

      {!v.executed && wallet.status === "connected" && (
        <Section title="ETH Deposit & Withdrawal">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dep-eth">Deposit ETH</Label>
              <Input id="dep-eth" placeholder="0.01" value={ethIn} onChange={(e) => setEthIn(e.target.value)} />
              <Button disabled={busy || !ethIn.trim() || Number(ethIn) <= 0} onClick={() => void runTx("Deposit ETH", "funds", async () => walletContract(await wallet.getSigner()).deposit(vaultId, { value: parseEther(ethIn.trim()) }), () => setEthIn(""))}>
                Deposit ETH
              </Button>
            </div>
            {isOwner && (
              <div className="space-y-2">
                <Label htmlFor="wd-eth">Withdraw ETH (Owner)</Label>
                <Input id="wd-eth" placeholder="0.01" value={ethOut} onChange={(e) => setEthOut(e.target.value)} />
                <Button variant="outline" disabled={busy || !ethOut.trim() || Number(ethOut) <= 0} onClick={() => void runTx("Withdraw ETH", "funds", async () => walletContract(await wallet.getSigner()).withdraw(vaultId, parseEther(ethOut.trim())), () => setEthOut(""))}>
                  Withdraw ETH
                </Button>
              </div>
            )}
          </div>
          {txMsg?.area === "funds" && txMsg.hash && (
            <div className="mt-3 rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm">
              <div className="text-muted-foreground">{txMsg.text}</div>
              <div className="mt-1"><TxLink hash={txMsg.hash} label="View on Sepolia Etherscan" /></div>
            </div>
          )}
        </Section>
      )}

      <Section title="Beneficiaries" description="Percentages must total 100%. Editable while Active or Warning.">
        <div className="space-y-2">
          {benRows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[11rem_1fr_7rem_auto] sm:items-end">
              <div><Label htmlFor={`b-n-${i}`}>Name</Label><Input id={`b-n-${i}`} placeholder="e.g. Alice" value={r.name} disabled={!canConfig} onChange={(e) => { setDirtyBen(true); setBenRows((x) => x.map((row, j) => (j === i ? { ...row, name: e.target.value } : row))); }} /></div>
              <div><Label htmlFor={`b-a-${i}`}>Address</Label><Input id={`b-a-${i}`} className="font-mono" value={r.address} disabled={!canConfig} onChange={(e) => { setDirtyBen(true); setBenRows((x) => x.map((row, j) => (j === i ? { ...row, address: e.target.value } : row))); }} /></div>
              <div><Label htmlFor={`b-p-${i}`}>Percent (%)</Label><Input id={`b-p-${i}`} value={r.percent} disabled={!canConfig} onChange={(e) => { setDirtyBen(true); setBenRows((x) => x.map((row, j) => (j === i ? { ...row, percent: e.target.value } : row))); }} /></div>
              {canConfig && benRows.length > 1 && <Button variant="ghost" size="icon" onClick={() => { setDirtyBen(true); setBenRows((x) => x.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          ))}
        </div>
        {canConfig && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setDirtyBen(true); setBenRows((x) => [...x, { name: "", address: "", percent: "" }]); }}><Plus className="h-4 w-4" /> Add beneficiary</Button>
            <Button disabled={busy || !dirtyBen || !benValid} onClick={saveBeneficiaries}>Save beneficiaries</Button>
          </div>
        )}
        {txMsg?.area === "beneficiaries" && txMsg.hash && (
          <div className="mt-3 rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm">
            <div className="text-muted-foreground">{txMsg.text}</div>
            <div className="mt-1"><TxLink hash={txMsg.hash} label="View on Sepolia Etherscan" /></div>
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
