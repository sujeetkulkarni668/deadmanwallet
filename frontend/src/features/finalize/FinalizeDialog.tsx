import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AddressLink, Notice } from "@/components/common/parts";
import { TxStatus, useTxRunner, type TxPlan } from "@/components/tx/tx";
import { NETWORK_NAME } from "@/contracts/config";
import { vaultAt, type VaultModel } from "@/contracts/vault";
import { useReadProvider } from "@/hooks/data";
import { formatUnitsStr } from "@/utils/format";
import { STAGE, STAGE_LABEL } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

const DELAY_SECONDS = 3;
const PHRASE = "EXECUTE";

/**
 * Finalization is irreversible and permissionless. These safeguards (fresh on-chain read, simulation, acknowledgement,
 * typed phrase, short delay) exist only to prevent accidents and stale information. They do NOT restrict anyone who
 * calls the contract directly: the contract's own rules are the only authority.
 */
export function FinalizeDialog({ model, open, onOpenChange }: { model: VaultModel; open: boolean; onOpenChange: (open: boolean) => void }) {
  const wallet = useWallet();
  const provider = useReadProvider();
  const runner = useTxRunner();
  const [acknowledged, setAcknowledged] = useState(false);
  const [typed, setTyped] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(DELAY_SECONDS);

  useEffect(() => {
    if (!open) return;
    setAcknowledged(false); setTyped(""); setSecondsLeft(DELAY_SECONDS); runner.reset();
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const preview = useQuery({
    queryKey: ["snapshot-preview", model.address, open],
    enabled: open && Boolean(provider),
    queryFn: () => vaultAt(provider!, model.address).previewSnapshot(),
  });

  const busy = runner.phase.kind === "wallet" || runner.phase.kind === "pending";
  const done = runner.phase.kind === "confirmed";
  const ready = secondsLeft === 0 && acknowledged && typed === PHRASE && !busy && !done && wallet.status === "connected";

  const plan: TxPlan = {
    title: "Finalize inheritance",
    to: model.address,
    details: [],
    estimate: async () => 0n,
    send: async () => {
      // 1. Fresh read of the stage at the latest block. Abort before any wallet prompt if it changed.
      const stage = Number(await vaultAt(provider!, model.address).stage());
      if (stage !== STAGE.CLAIMABLE) throw new Error(`The vault is no longer claimable (current stage: ${STAGE_LABEL[stage] ?? "unknown"}). Nothing was sent.`);
      // 2. Simulate. If the contract would revert, show why and abort before any wallet prompt.
      const signerVault = vaultAt(await wallet.getSigner(), model.address);
      await signerVault.finalize.staticCall();
      // 3. Only now ask the wallet.
      return signerVault.finalize();
    },
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent hideClose={busy}>
        <DialogHeader>
          <DialogTitle className="text-destructive">This permanently executes the inheritance</DialogTitle>
          <DialogDescription>Read this carefully. Finalization cannot be undone.</DialogDescription>
        </DialogHeader>

        <ul className="ml-4 list-disc space-y-1.5 text-sm">
          <li>The owner will <strong>lose the ability to check in, cancel or withdraw</strong>, permanently.</li>
          <li>Allocations and amounts are <strong>frozen at a snapshot</strong> taken in this transaction.</li>
          <li>If the owner has a recovery transaction pending right now, <strong>it may fail</strong>: whichever transaction is mined first wins.</li>
          <li>Any token that fails its balance check is marked <strong>FAILED and its balance is stranded forever</strong>.</li>
        </ul>

        <div className="mt-4 space-y-1 rounded-md border border-border p-3 text-sm">
          <div className="flex justify-between gap-3"><span className="text-muted-foreground">Vault</span><AddressLink address={model.address} /></div>
          <div className="flex justify-between gap-3"><span className="text-muted-foreground">Network</span><span>{NETWORK_NAME}</span></div>
          <div className="flex justify-between gap-3"><span className="text-muted-foreground">Profile</span><span>{model.profile}</span></div>
          {preview.isPending && <div className="text-muted-foreground">Previewing the snapshot…</div>}
          {preview.isError && <div className="text-destructive">Could not preview the snapshot. You can still finalize, but you would not see which tokens might fail.</div>}
          {preview.data && (
            <>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">ETH to be snapshotted</span><span>{formatUnitsStr(preview.data.ethBalance, 18)} ETH</span></div>
              {preview.data.items.map((it) => {
                const t = model.tokens.find((x) => x.address.toLowerCase() === it.token.toLowerCase());
                return (
                  <div key={it.token} className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{t?.symbol ?? "Token"}</span>
                    {it.ok ? <span>{formatUnitsStr(it.balance, t?.decimals ?? 18)}</span> : <span className="text-destructive">Would FAIL: balance stranded forever</span>}
                  </div>
                );
              })}
            </>
          )}
        </div>

        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} disabled={busy || done} />
            <span>I understand this permanently ends the owner's ability to check in, cancel or withdraw, and cannot be undone.</span>
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="finalize-phrase">Type {PHRASE} to confirm</Label>
            <Input id="finalize-phrase" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy || done} />
          </div>
        </div>

        <div className="mt-4"><TxStatus phase={runner.phase} /></div>
        <div className="mt-3"><Notice>These confirmations are interface safeguards only. They do not restrict anyone who calls the contract directly.</Notice></div>

        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{done ? "Close" : "Cancel"}</Button>
          {!done && (
            <Button variant="destructive" disabled={!ready} onClick={() => void runner.run(plan)}>
              {secondsLeft > 0 ? `Wait ${secondsLeft}s…` : "Permanently execute inheritance"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
