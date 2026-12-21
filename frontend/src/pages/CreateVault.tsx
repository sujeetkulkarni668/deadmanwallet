import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Interface, getAddress, isAddress, parseEther } from "ethers";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Notice, PageHeader, Section, TxLink } from "@/components/common/parts";
import { DurationInput, type Unit } from "@/components/common/DurationInput";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { DEAD_MANS_WALLET_ABI } from "@/contracts/simpleAbi";
import { walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { DAY, formatDuration, sameAddress } from "@/utils/format";
import { useWallet } from "@/wallet/WalletContext";

const DEFAULTS = {
  PRODUCTION: { i: 30 * DAY, w: 3 * DAY, g: 14 * DAY },
  TEST: { i: 60, w: 15, g: 30 },
} as const;

export default function CreateVault() {
  const wallet = useWallet();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"PRODUCTION" | "TEST">("PRODUCTION");
  const [t, setT] = useState({ ...DEFAULTS.PRODUCTION });
  const [ethDeposit, setEthDeposit] = useState("");
  const [benRows, setBenRows] = useState<{ name: string; address: string; percent: string }[]>([
    { name: "", address: "", percent: "100" },
  ]);
  const [busy, setBusy] = useState(false);
  const [pendingHash, setPendingHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: "PRODUCTION" | "TEST") => {
    setMode(next);
    setT({ ...DEFAULTS[next] });
  };

  const units: Unit[] = mode === "TEST" ? ["minutes", "seconds"] : ["days"];
  const timingsValid = t.i > 0 && t.w > 0 && t.g > 0 && t.w < t.i;

  const totalPct = benRows.reduce((acc, r) => acc + (Number(r.percent) || 0), 0);
  const parsedAddrs = benRows.map((r) => (isAddress(r.address.trim()) ? getAddress(r.address.trim()) : null));
  const uniqueAddrs = new Set(parsedAddrs.filter(Boolean));
  const noSelfBeneficiary = !wallet.address || parsedAddrs.every((a) => !a || !sameAddress(a, wallet.address!));
  const benValid =
    benRows.length >= 1 &&
    benRows.length <= 10 &&
    parsedAddrs.every(Boolean) &&
    uniqueAddrs.size === benRows.length &&
    noSelfBeneficiary &&
    benRows.every((r) => Number(r.percent) > 0) &&
    Math.round(totalPct * 100) === 10_000;

  let depositWei = 0n;
  let depositValid = true;
  if (ethDeposit.trim() !== "") {
    try {
      depositWei = parseEther(ethDeposit.trim());
      if (depositWei < 0n) depositValid = false;
    } catch {
      depositValid = false;
    }
  }

  const canCreate =
    wallet.status === "connected" &&
    !wallet.wrongNetwork &&
    Boolean(CONTRACT_ADDRESS) &&
    timingsValid &&
    benValid &&
    depositValid &&
    !busy;

  const create = async () => {
    setError(null);
    setPendingHash(null);
    setBusy(true);
    try {
      const signer = await wallet.getSigner();
      const c = walletContract(signer);
      const addrs = benRows.map((r) => getAddress(r.address.trim()));
      const names = benRows.map((r) => r.name.trim());
      const bps = benRows.map((r) => Math.round(Number(r.percent) * 100));
      const tx = await c.createVault(BigInt(t.i), BigInt(t.w), BigInt(t.g), addrs, names, bps, { value: depositWei });
      setPendingHash(tx.hash);
      const rcpt = await tx.wait(1);
      const iface = new Interface(DEAD_MANS_WALLET_ABI);
      for (const log of rcpt.logs) {
        try {
          const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
          if (parsed?.name === "VaultCreated") {
            navigate(`/vault/${String(parsed.args.vaultId)}?created=1&tx=${tx.hash}`);
            return;
          }
        } catch {
          /* ignore */
        }
      }
      navigate("/dashboard");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Create a vault" description="Create an inheritance vault and assign beneficiaries directly on Ethereum Sepolia." />
      {wallet.status !== "connected" && <Notice variant="info">Connect your MetaMask wallet to create a vault.</Notice>}

      <Section title="Profile" description="Production uses days. Test uses minutes or seconds and is only applicable for testing.">
        <div className="flex flex-wrap gap-2">
          <Button variant={mode === "PRODUCTION" ? "default" : "outline"} onClick={() => switchMode("PRODUCTION")}>Production</Button>
          <Button variant={mode === "TEST" ? "default" : "outline"} onClick={() => switchMode("TEST")}>Test</Button>
        </div>
      </Section>

      {mode === "TEST" && (
        <Notice variant="warning" title="Test profile">
          All timings are in minutes or seconds. This is only applicable for testing.
        </Notice>
      )}

      <Section title="Check-in timings" description={`Current: interval ${formatDuration(t.i)}, warning ${formatDuration(t.w)}, grace ${formatDuration(t.g)}.`}>
        <div className="grid gap-4 sm:grid-cols-3">
          <DurationInput key={`i-${mode}`} id="interval" label="Check-in interval" seconds={t.i} allowed={units} onChange={(v) => setT((s) => ({ ...s, i: v }))} />
          <DurationInput key={`w-${mode}`} id="warning" label="Warning window" seconds={t.w} allowed={units} onChange={(v) => setT((s) => ({ ...s, w: v }))} />
          <DurationInput key={`g-${mode}`} id="grace" label="Grace period" seconds={t.g} allowed={units} onChange={(v) => setT((s) => ({ ...s, g: v }))} />
        </div>
        {!timingsValid && <div className="mt-4"><Notice variant="destructive">All timings must be &gt; 0 and Warning window must be shorter than Check-in interval.</Notice></div>}
      </Section>

      <Section title="Beneficiaries" description={`Add 1 to 10 beneficiaries with a name, wallet address, and share. Total must equal 100% (currently ${totalPct.toFixed(0)}%).`}>
        <div className="space-y-3">
          {benRows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[11rem_1fr_7rem_auto] sm:items-end">
              <div>
                <Label htmlFor={`ben-name-${i}`}>Name</Label>
                <Input
                  id={`ben-name-${i}`}
                  placeholder="e.g. Alice"
                  value={r.name}
                  onChange={(e) => setBenRows((rows) => rows.map((row, j) => (j === i ? { ...row, name: e.target.value } : row)))}
                />
              </div>
              <div>
                <Label htmlFor={`ben-addr-${i}`}>Beneficiary {i + 1} address</Label>
                <Input
                  id={`ben-addr-${i}`}
                  className="font-mono"
                  placeholder="0x..."
                  value={r.address}
                  onChange={(e) => setBenRows((rows) => rows.map((row, j) => (j === i ? { ...row, address: e.target.value } : row)))}
                />
              </div>
              <div>
                <Label htmlFor={`ben-pct-${i}`}>Share (%)</Label>
                <Input
                  id={`ben-pct-${i}`}
                  inputMode="decimal"
                  placeholder="50"
                  value={r.percent}
                  onChange={(e) => setBenRows((rows) => rows.map((row, j) => (j === i ? { ...row, percent: e.target.value } : row)))}
                />
              </div>
              {benRows.length > 1 && (
                <Button variant="ghost" size="icon" aria-label="Remove beneficiary" onClick={() => setBenRows((rows) => rows.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            disabled={benRows.length >= 10}
            onClick={() => setBenRows((rows) => [...rows, { name: "", address: "", percent: "" }])}
          >
            <Plus className="h-4 w-4" /> Add beneficiary
          </Button>
        </div>
        {!noSelfBeneficiary && <div className="mt-3"><Notice variant="destructive">You cannot add your own wallet address as a beneficiary.</Notice></div>}
        {!benValid && noSelfBeneficiary && (
          <div className="mt-3">
            <Notice variant="warning">Enter valid, unique Ethereum addresses and ensure shares add up to exactly 100%.</Notice>
          </div>
        )}
      </Section>

      <Section title="Initial ETH deposit (optional)" description="You can fund the vault now or deposit ETH later.">
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="init-eth">Amount (ETH)</Label>
          <Input id="init-eth" placeholder="0.01" value={ethDeposit} onChange={(e) => setEthDeposit(e.target.value)} />
        </div>
        {!depositValid && <div className="mt-3"><Notice variant="destructive">Enter a valid ETH amount.</Notice></div>}
        {error && <div className="mt-4"><Notice variant="destructive">{error}</Notice></div>}
        <div className="mt-6 space-y-3">
          <Button disabled={!canCreate} onClick={() => void create()}>{busy ? "Confirming in MetaMask…" : "Create vault"}</Button>
          {pendingHash && (
            <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm">
              <div className="text-muted-foreground">Transaction submitted. Waiting for Sepolia confirmation…</div>
              <div className="mt-1"><TxLink hash={pendingHash} label="View on Sepolia Etherscan" /></div>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
