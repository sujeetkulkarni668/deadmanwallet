import { useEffect, useMemo, useState } from "react";
import { getAddress } from "ethers";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, EmptyState, Notice, PageHeader, Section } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { useAllClaims } from "@/hooks/data";
import { useSession } from "@/hooks/useSession";
import { api } from "@/services/api";
import { bpsToPercent, formatUnitsStr, shareOf } from "@/utils/format";
import { STAGE } from "@/utils/stage";
import { MAX_BENEFICIARIES, validateBeneficiaries, type BeneficiaryRow } from "@/utils/validation";

export default function Beneficiaries() {
  return <VaultFrame>{(ctx) => <Editor {...ctx} />}</VaultFrame>;
}

interface Row extends BeneficiaryRow { name: string }

function Editor({ model, viewer, readOnly }: VaultCtx) {
  const tx = useTxFlow();
  const c = useSignerContracts();
  const session = useSession();
  const claims = useAllClaims(model);
  const editable = viewer.isOwner && !readOnly && (model.stage === STAGE.ACTIVE || model.stage === STAGE.WARNING);
  const initial: Row[] = useMemo(() => model.beneficiaries.map((b) => ({ address: b.address, percent: bpsToPercent(b.bps).replace("%", ""), name: "" })), [model.beneficiaries]);
  const [rows, setRows] = useState<Row[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  useEffect(() => { if (!dirty) setRows(initial); }, [initial, dirty]);

  const canNames = session.status === "signed-in" && !session.mismatch && viewer.isOwner;
  useEffect(() => {
    if (!canNames) return;
    api.getBeneficiaryLabels(model.address).then((r) => {
      const byAddr = new Map(r.labels.map((l) => [l.address.toLowerCase(), l.displayName]));
      setRows((cur) => cur.map((x) => ({ ...x, name: byAddr.get(x.address.toLowerCase()) ?? x.name })));
    }).catch(() => undefined);
  }, [canNames, model.address]);

  const check = validateBeneficiaries(rows, { owner: model.owner, guardians: model.guardians });
  const update = (i: number, patch: Partial<Row>) => { setDirty(true); setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x))); };

  const save = () => {
    if (!check.bps) return;
    const addrs = rows.map((r) => getAddress(r.address.trim()));
    const bps = check.bps;
    tx.start({
      title: "Save beneficiaries", to: model.address,
      details: rows.map((r, i) => ({ label: `Beneficiary ${i + 1}`, value: `${r.address.trim()} · ${bpsToPercent(bps[i]!)}` })),
      consequences: rows.length === 0 ? ["Removes every beneficiary. The vault cannot be finalized without beneficiaries."] : ["Replaces the whole list atomically. Allocations must total exactly 100%.", "Allowed only while the vault is Active or in Warning."],
      estimate: async () => (await c.vault(model.address)).setBeneficiaries.estimateGas(addrs, bps),
      send: async () => (await c.vault(model.address)).setBeneficiaries(addrs, bps),
      onConfirmed: async () => {
        setDirty(false);
        if (canNames) {
          try { await api.putBeneficiaryLabels(model.address, rows.filter((r) => r.name.trim()).map((r) => ({ address: r.address.trim().toLowerCase(), displayName: r.name.trim() }))); } catch { setSaveMsg("Beneficiaries were saved on-chain, but the display names could not be saved."); }
        }
      },
    });
  };

  const executed = model.executed;
  const base = (asset: "eth" | number) => (asset === "eth" ? (executed ? model.ethSnapshot : model.ethBalance) : (executed ? model.tokens[asset]!.snapshot : model.tokens[asset]!.balance));

  return (
    <div className="space-y-6">
      <PageHeader title="Beneficiaries" description="Percentages are exact (basis points) and must total 100%. Guardians and the owner cannot be beneficiaries." />
      {!editable && <Notice variant="info">{executed ? "The vault is executed: allocations are frozen." : viewer.isOwner ? "Changes are only possible while the vault is Active or in Warning (and your wallet is connected to the right network)." : "Only the vault owner can change beneficiaries."}</Notice>}
      {saveMsg && <Notice variant="warning">{saveMsg}</Notice>}

      <Section title="Allocations">
        {rows.length === 0 && <EmptyState title="No beneficiaries">Without beneficiaries the vault can never be finalized.</EmptyState>}
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto] sm:items-end">
              <div className="space-y-1"><Label htmlFor={`a${i}`}>Address</Label><Input id={`a${i}`} className="font-mono" value={r.address} disabled={!editable} onChange={(e) => update(i, { address: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`p${i}`}>Percent</Label><Input id={`p${i}`} inputMode="decimal" value={r.percent} disabled={!editable} onChange={(e) => update(i, { percent: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`n${i}`}>Name (private note)</Label><Input id={`n${i}`} value={r.name} disabled={!editable || !canNames} placeholder={canNames ? "optional" : "sign in to add names"} onChange={(e) => update(i, { name: e.target.value })} /></div>
              {editable && <Button variant="ghost" size="icon" aria-label={`Remove beneficiary ${i + 1}`} onClick={() => { setDirty(true); setRows((x) => x.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          ))}
        </div>
        {editable && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" disabled={rows.length >= MAX_BENEFICIARIES} onClick={() => { setDirty(true); setRows((x) => [...x, { address: "", percent: "", name: "" }]); }}><Plus className="h-4 w-4" /> Add beneficiary</Button>
            <Button disabled={!dirty || check.errors.length > 0} onClick={save}>Review and save</Button>
          </div>
        )}
        {editable && check.errors.length > 0 && rows.length > 0 && <div className="mt-4"><Notice variant="destructive"><ul className="ml-4 list-disc">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice></div>}
        {rows.length > 0 && <p className="mt-3 text-sm text-muted-foreground">Total: {(check.totalBps / 100).toFixed(2)}%</p>}
      </Section>

      {model.beneficiaries.length > 0 && (
        <Section title={executed ? "Entitlements (from the finalization snapshot)" : "Estimated values (from current balances)"} description={executed ? "Fixed at finalization. Later transfers to the vault change nothing." : "Estimates only. The real split is taken from balances at the moment of finalization."}>
          <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
            {model.beneficiaries.map((b, i) => <div key={b.address} style={{ width: `${b.bps / 100}%` }} className={i % 2 ? "bg-primary/60" : "bg-primary"} title={`${bpsToPercent(b.bps)}`} />)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className="py-2 pr-3">Beneficiary</th><th className="pr-3">Share</th><th className="pr-3">ETH</th>{model.tokens.map((t) => <th key={t.address} className="pr-3">{t.symbol}</th>)}{executed && <th>Claimed</th>}</tr></thead>
              <tbody>
                {model.beneficiaries.map((b) => {
                  const st = claims.data?.get(b.address.toLowerCase());
                  return (
                    <tr key={b.address} className="border-t border-border">
                      <td className="py-2 pr-3"><AddressLink address={b.address} /></td>
                      <td className="pr-3">{bpsToPercent(b.bps)}</td>
                      <td className="pr-3">{formatUnitsStr(shareOf(base("eth") as bigint, b.bps), 18)}</td>
                      {model.tokens.map((t, i) => <td key={t.address} className="pr-3">{t.status === 2 ? <span className="text-destructive">failed</span> : formatUnitsStr(shareOf(base(i) as bigint, b.bps), t.decimals)}</td>)}
                      {executed && <td>{claims.isPending ? "…" : claims.isError ? "unavailable" : st ? `${st.ethClaimed ? "ETH ✓" : "ETH –"}${st.tokens.map((x, i) => ` ${model.tokens[i]?.symbol ?? ""} ${x.claimed ? "✓" : "–"}`).join("")}` : "—"}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Each amount is floor(snapshot × share ÷ 100%). Rounding dust (less than one unit per beneficiary) stays in the vault.</p>
        </Section>
      )}
      {tx.dialog}
    </div>
  );
}
