import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Interface } from "ethers";
import { Button } from "@/components/ui/button";
import { Notice, PageHeader, Section, TxLink } from "@/components/common/parts";
import { DurationInput, type Unit } from "@/components/common/DurationInput";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { DEAD_MANS_WALLET_ABI } from "@/contracts/simpleAbi";
import { walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { DAY, formatDuration } from "@/utils/format";
import { useWallet } from "@/wallet/WalletContext";

const DEFAULTS = {
  PRODUCTION: { i: 30 * DAY, w: 3 * DAY, g: 14 * DAY, c: 7 * DAY },
  TEST: { i: 60, w: 15, g: 30, c: 30 },
} as const;

export default function CreateVault() {
  const wallet = useWallet();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"PRODUCTION" | "TEST">("PRODUCTION");
  const [t, setT] = useState({ ...DEFAULTS.PRODUCTION });
  const [busy, setBusy] = useState(false);
  const [pendingHash, setPendingHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: "PRODUCTION" | "TEST") => {
    setMode(next);
    setT({ ...DEFAULTS[next] });
  };

  const units: Unit[] = mode === "TEST" ? ["minutes", "seconds"] : ["days"];
  const valid = t.i > 0 && t.w > 0 && t.g > 0 && t.c > 0 && t.w < t.i;
  const canCreate = wallet.status === "connected" && !wallet.wrongNetwork && Boolean(CONTRACT_ADDRESS) && valid && !busy;

  const create = async () => {
    setError(null);
    setPendingHash(null);
    setBusy(true);
    try {
      const signer = await wallet.getSigner();
      const c = walletContract(signer);
      const tx = await c.createVault(BigInt(t.i), BigInt(t.w), BigInt(t.g), BigInt(t.c));
      setPendingHash(tx.hash);
      const rcpt = await tx.wait(1);
      const iface = new Interface(DEAD_MANS_WALLET_ABI);
      for (const log of rcpt.logs) {
        try {
          const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
          if (parsed?.name === "VaultCreated") {
            navigate(`/vault/${String(parsed.args.vaultId)}`);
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
      <PageHeader title="Create a vault" description="Creates a new inheritance vault directly in DeadMansWallet.sol." />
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

      <Section title="Check-in timings" description={`Current: interval ${formatDuration(t.i)}, warning ${formatDuration(t.w)}, grace ${formatDuration(t.g)}, challenge ${formatDuration(t.c)}.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <DurationInput key={`i-${mode}`} id="interval" label="Check-in interval" seconds={t.i} allowed={units} onChange={(v) => setT((s) => ({ ...s, i: v }))} />
          <DurationInput key={`w-${mode}`} id="warning" label="Warning window" seconds={t.w} allowed={units} onChange={(v) => setT((s) => ({ ...s, w: v }))} />
          <DurationInput key={`g-${mode}`} id="grace" label="Grace period" seconds={t.g} allowed={units} onChange={(v) => setT((s) => ({ ...s, g: v }))} />
          <DurationInput key={`c-${mode}`} id="challenge" label="Final challenge period" seconds={t.c} allowed={units} onChange={(v) => setT((s) => ({ ...s, c: v }))} />
        </div>
        {!valid && <div className="mt-4"><Notice variant="destructive">All timings must be &gt; 0 and Warning window must be shorter than Check-in interval.</Notice></div>}
        {pendingHash && <div className="mt-4"><Notice variant="info">Transaction submitted. Waiting for Sepolia confirmation… <TxLink hash={pendingHash} /></Notice></div>}
        {error && <div className="mt-4"><Notice variant="destructive">{error}</Notice></div>}
        <div className="mt-6">
          <Button disabled={!canCreate} onClick={() => void create()}>{busy ? "Confirming in MetaMask…" : "Create vault"}</Button>
        </div>
      </Section>
    </div>
  );
}
