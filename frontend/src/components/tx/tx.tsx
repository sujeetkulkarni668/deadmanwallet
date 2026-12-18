import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ContractTransactionReceipt, ContractTransactionResponse, TransactionReceipt, TransactionResponse } from "ethers";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AddressLink, Notice, TxLink } from "@/components/common/parts";
import { CHAIN_ID, NETWORK_NAME } from "@/contracts/config";
import { erc20At, factoryAt, legacyAt, vaultAt } from "@/contracts/vault";
import { describeError, isUserRejection } from "@/utils/errors";
import { useWallet } from "@/wallet/WalletContext";

/** A single transaction the user is about to approve. Everything shown in the review dialog comes from the plan. */
export interface TxPlan {
  title: string;
  /** Contract (or recipient) the transaction goes to. */
  to: string;
  details: { label: string; value: ReactNode }[];
  consequences?: string[];
  danger?: boolean;
  /** Gas estimate from the connected wallet's account. A failure here is shown and blocks sending. */
  estimate: () => Promise<bigint>;
  send: () => Promise<ContractTransactionResponse | TransactionResponse>;
  onConfirmed?: (receipt: ContractTransactionReceipt | TransactionReceipt) => void | Promise<void>;
}

export type TxPhase =
  | { kind: "idle" }
  | { kind: "wallet" }
  | { kind: "pending"; hash: string }
  | { kind: "confirmed"; hash: string }
  | { kind: "failed"; message: string; hash?: string };

/**
 * Sends a plan and tracks it honestly. "confirmed" is only ever set after the transaction was mined and its receipt
 * status is 1. A wallet rejection returns to idle without an error. A mined-but-reverted transaction is a failure.
 */
export function useTxRunner() {
  const wallet = useWallet();
  const qc = useQueryClient();
  const [phase, setPhase] = useState<TxPhase>({ kind: "idle" });

  const run = useCallback(
    async (plan: TxPlan): Promise<boolean> => {
      setPhase({ kind: "wallet" });
      let hash: string | undefined;
      try {
        await wallet.ensureNetwork();
        const tx = await plan.send();
        hash = tx.hash;
        setPhase({ kind: "pending", hash });
        const receipt = await tx.wait(1);
        if (!receipt || receipt.status !== 1) {
          setPhase({ kind: "failed", hash, message: "The transaction was mined but reverted. Nothing changed." });
          return false;
        }
        setPhase({ kind: "confirmed", hash });
        await qc.invalidateQueries();
        await plan.onConfirmed?.(receipt);
        return true;
      } catch (err) {
        const e = err as { code?: string; reason?: string; replacement?: { hash: string }; receipt?: { status?: number } | null };
        // A sped-up transaction ("repriced") replaces the original with the same effect.
        if (e.code === "TRANSACTION_REPLACED" && e.reason === "repriced" && e.receipt?.status === 1 && e.replacement) {
          setPhase({ kind: "confirmed", hash: e.replacement.hash });
          await qc.invalidateQueries();
          return true;
        }
        if (isUserRejection(err)) {
          setPhase({ kind: "idle" });
          return false;
        }
        setPhase({ kind: "failed", hash, message: describeError(err) });
        return false;
      }
    },
    [wallet, qc],
  );

  const reset = useCallback(() => setPhase({ kind: "idle" }), []);
  return { phase, run, reset };
}

export type GasState = { state: "loading" } | { state: "ok"; gas: bigint } | { state: "error"; message: string };

/** Estimates gas for a plan. Re-runs when `attempt` changes. */
export function useGasEstimate(plan: TxPlan | null, attempt = 0): GasState {
  const [gas, setGas] = useState<GasState>({ state: "loading" });
  useEffect(() => {
    if (!plan) return;
    let cancelled = false;
    setGas({ state: "loading" });
    plan.estimate().then(
      (g) => { if (!cancelled) setGas({ state: "ok", gas: g }); },
      (e) => { if (!cancelled) setGas({ state: "error", message: describeError(e) }); },
    );
    return () => { cancelled = true; };
  }, [plan, attempt]);
  return gas;
}

export function TxStatus({ phase }: { phase: TxPhase }) {
  switch (phase.kind) {
    case "wallet":
      return <Notice variant="info"><span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Waiting for you to approve in your wallet…</span></Notice>;
    case "pending":
      return <Notice variant="info"><span className="flex flex-wrap items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Submitted, waiting for confirmation. <TxLink hash={phase.hash} /></span></Notice>;
    case "confirmed":
      return <Notice variant="info"><span className="flex flex-wrap items-center gap-2"><CheckCircle2 className="h-4 w-4 text-primary" /> Confirmed on-chain. <TxLink hash={phase.hash} /></span></Notice>;
    case "failed":
      return <Notice variant="destructive"><span className="flex flex-wrap items-start gap-2"><XCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{phase.message}{phase.hash && <> <TxLink hash={phase.hash} /></>}</span></span></Notice>;
    default:
      return null;
  }
}

/** Review, approve and track one transaction. Render `dialog` once in the page and call `start(plan)`. */
export function useTxFlow() {
  const [plan, setPlan] = useState<TxPlan | null>(null);
  const [attempt, setAttempt] = useState(0);
  const wallet = useWallet();
  const runner = useTxRunner();
  const gas = useGasEstimate(plan, attempt);

  const close = useCallback(() => { setPlan(null); runner.reset(); }, [runner]);
  const start = useCallback((p: TxPlan) => { runner.reset(); setAttempt(0); setPlan(p); }, [runner]);

  const busy = runner.phase.kind === "wallet";
  const done = runner.phase.kind === "confirmed";
  const canSend = plan !== null && gas.state === "ok" && (runner.phase.kind === "idle" || runner.phase.kind === "failed");

  const dialog = (
    <Dialog open={plan !== null} onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent hideClose={busy}>
        {plan && (
          <>
            <DialogHeader>
              <DialogTitle>{plan.title}</DialogTitle>
              <DialogDescription>Review before approving in your wallet. Nothing is sent until you confirm there.</DialogDescription>
            </DialogHeader>

            <dl className="space-y-2 text-sm">
              <Line label="Network">{NETWORK_NAME} (chain {CHAIN_ID})</Line>
              <Line label="From">{wallet.address ? <AddressLink address={wallet.address} /> : "—"}</Line>
              <Line label="To"><AddressLink address={plan.to} /></Line>
              {plan.details.map((d) => <Line key={d.label} label={d.label}>{d.value}</Line>)}
              <Line label="Estimated gas">
                {gas.state === "loading" && "Estimating…"}
                {gas.state === "ok" && `${gas.gas.toString()} units`}
                {gas.state === "error" && <span className="text-destructive">Cannot be sent: {gas.message}</span>}
              </Line>
            </dl>

            {plan.consequences && plan.consequences.length > 0 && (
              <div className="mt-4"><Notice variant={plan.danger ? "warning" : "default"} title="What this does"><ul className="ml-4 list-disc space-y-1">{plan.consequences.map((c) => <li key={c}>{c}</li>)}</ul></Notice></div>
            )}
            <div className="mt-4"><TxStatus phase={runner.phase} /></div>

            <DialogFooter>
              {gas.state === "error" && <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Estimate again</Button>}
              <Button variant="outline" disabled={busy} onClick={close}>{done ? "Close" : "Cancel"}</Button>
              {!done && <Button variant={plan.danger ? "destructive" : "default"} disabled={!canSend} onClick={() => void runner.run(plan)}>{runner.phase.kind === "failed" ? "Try again" : "Confirm in wallet"}</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );

  return { start, dialog };
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border pb-2 last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-all text-right">{children}</dd>
    </div>
  );
}

/** Contract handles bound to the connected wallet's signer, for building plans. */
export function useSignerContracts() {
  const wallet = useWallet();
  return {
    vault: async (address: string) => vaultAt(await wallet.getSigner(), address),
    factory: async (address: string) => factoryAt(await wallet.getSigner(), address),
    legacy: async (address: string) => legacyAt(await wallet.getSigner(), address),
    erc20: async (address: string) => erc20At(await wallet.getSigner(), address),
    signer: () => wallet.getSigner(),
  };
}
