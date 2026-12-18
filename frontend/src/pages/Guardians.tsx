import { useEffect, useMemo, useState } from "react";
import { getAddress } from "ethers";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, EmptyState, Notice, PageHeader, Row, Section, Stat } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { useGuardianApprovals, useVaultEvents } from "@/hooks/data";
import { describeEvent } from "@/utils/events";
import { formatDateTime } from "@/utils/format";
import { STAGE } from "@/utils/stage";
import { MAX_GUARDIANS, validateGuardians } from "@/utils/validation";

export default function Guardians() {
  return <VaultFrame>{(ctx) => <Page {...ctx} />}</VaultFrame>;
}

function Page({ model, viewer, readOnly }: VaultCtx) {
  const tx = useTxFlow();
  const c = useSignerContracts();
  const approvals = useGuardianApprovals(model);
  const events = useVaultEvents(model.address);
  const editable = viewer.isOwner && !readOnly && (model.stage === STAGE.ACTIVE || model.stage === STAGE.WARNING);
  const initial = useMemo(() => [...model.guardians], [model.guardians]);
  const [list, setList] = useState<string[]>(initial);
  const [threshold, setThreshold] = useState(String(model.threshold));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) { setList(initial); setThreshold(String(model.threshold)); } }, [initial, model.threshold, dirty]);

  const t = Number(threshold);
  const check = validateGuardians(list, Number.isInteger(t) ? t : -1, { owner: model.owner, beneficiaries: model.beneficiaries.map((b) => b.address) });
  const canApprove = !readOnly && viewer.isGuardian && model.stage === STAGE.GUARDIAN_REVIEW && model.guardianConfigValid && approvals.data?.get((viewer.address ?? "").toLowerCase()) === false;

  const save = () => {
    const addrs = list.map((a) => getAddress(a.trim()));
    tx.start({
      title: list.length === 0 ? "Remove all guardians" : "Save guardians", to: model.address,
      details: [...addrs.map((a, i) => ({ label: `Guardian ${i + 1}`, value: a })), { label: "Approvals required", value: String(list.length === 0 ? 0 : t) }],
      danger: list.length === 0,
      consequences: list.length === 0
        ? ["With no guardians guardian quorum can never be reached, so the vault can never become claimable.", "Your assets stay under your control."]
        : ["Replaces the whole guardian set atomically and starts a new review round, discarding any earlier approvals.", "Guardians can only approve a review. They can never move assets.", "Allowed only while the vault is Active or in Warning."],
      estimate: async () => (await c.vault(model.address)).setGuardians.estimateGas(addrs, list.length === 0 ? 0 : t),
      send: async () => (await c.vault(model.address)).setGuardians(addrs, list.length === 0 ? 0 : t),
      onConfirmed: () => setDirty(false),
    });
  };

  const approve = () =>
    tx.start({
      title: "Approve the inheritance review", to: model.address, danger: true,
      details: [{ label: "Review round", value: model.reviewRound.toString() }, { label: "Approvals so far", value: `${model.approvals} of ${model.threshold}` }],
      consequences: ["You confirm that you have good reason to believe the owner cannot act.", "Your approval only counts in this round and is discarded if the owner checks in or the guardians change.", "You cannot move any assets."],
      estimate: async () => (await c.vault(model.address)).approve.estimateGas(model.reviewRound),
      send: async () => (await c.vault(model.address)).approve(model.reviewRound),
    });

  const guardianEvents = (events.data?.events ?? []).filter((e) => e.name === "GuardianApproved" || e.name === "QuorumReached" || e.name === "GuardiansSet").slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader title="Guardians" description="Guardians confirm that check-ins stopped. They can only approve a review. They cannot withdraw, change beneficiaries or timings, or recover your wallet." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Guardians" value={model.guardians.length} />
        <Stat label="Approvals required" value={model.guardians.length ? model.threshold : "—"} />
        <Stat label="Approved this round" value={model.guardians.length ? `${model.approvals}/${model.threshold}` : "—"} />
        <Stat label="Review round" value={model.reviewRound.toString()} hint="votes reset each round" />
      </div>

      {model.guardians.length === 0 && <Notice variant="warning" title="No guardians">Guardian quorum can never be reached, so this vault can never become claimable. That is safe but means nothing will ever be inherited.</Notice>}
      {model.quorumReachedAt > 0 && <Notice variant="info">Quorum was reached at {formatDateTime(model.quorumReachedAt)}.</Notice>}
      {viewer.isGuardian && <Notice variant="info" title="You are a guardian of this vault">{model.stage === STAGE.GUARDIAN_REVIEW ? "The review is open. You may approve once per round." : "You can approve only while the vault is in Guardian review."}{canApprove && <div className="mt-3"><Button variant="destructive" onClick={approve}>Approve review</Button></div>}</Notice>}

      <Section title="Guardian set">
        {list.length === 0 && <EmptyState title="No guardians configured" />}
        <div className="space-y-3">
          {list.map((g, i) => {
            const voted = approvals.data?.get(g.toLowerCase());
            return (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                <div className="space-y-1"><Label htmlFor={`g${i}`}>Guardian {i + 1}</Label><Input id={`g${i}`} className="font-mono" value={g} disabled={!editable} onChange={(e) => { setDirty(true); setList((l) => l.map((x, j) => (j === i ? e.target.value : x))); }} /></div>
                <div className="pb-2 text-sm">{dirty ? "" : model.stage === STAGE.GUARDIAN_REVIEW || model.quorumReachedAt > 0 ? (approvals.isPending ? "…" : voted ? "Approved" : "Not yet approved") : ""}</div>
                {editable && <Button variant="ghost" size="icon" aria-label={`Remove guardian ${i + 1}`} onClick={() => { setDirty(true); setList((l) => l.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>}
              </div>
            );
          })}
        </div>
        {editable && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <Button variant="outline" disabled={list.length >= MAX_GUARDIANS} onClick={() => { setDirty(true); setList((l) => [...l, ""]); }}><Plus className="h-4 w-4" /> Add guardian</Button>
              <div className="w-40 space-y-1"><Label htmlFor="threshold">Approvals required</Label><Input id="threshold" inputMode="numeric" value={threshold} onChange={(e) => { setDirty(true); setThreshold(e.target.value); }} /></div>
            </div>
            {dirty && check.errors.length > 0 && <Notice variant="destructive"><ul className="ml-4 list-disc">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
            <Button disabled={!dirty || check.errors.length > 0} onClick={save}>Review and save</Button>
          </div>
        )}
        {!editable && <p className="mt-4 text-sm text-muted-foreground">{viewer.isOwner ? "The guardian set can only be changed while the vault is Active or in Warning." : "Only the owner can change guardians."}</p>}
      </Section>

      <Section title="Rules enforced by the contract">
        <Row label="Count">0, or 3 to 7 guardians</Row>
        <Row label="Threshold">At least 2, and at least one below the number of guardians (so one unavailable guardian cannot block the process)</Row>
        <Row label="Exclusivity">A guardian can never be the owner or a beneficiary</Row>
        <Row label="Stale votes">A vote counts only in its own round. Any check-in, cancellation or change of guardians starts a new round.</Row>
      </Section>

      {guardianEvents.length > 0 && (
        <Section title="Guardian activity">
          <ul className="space-y-2 text-sm">{guardianEvents.map((e) => <li key={`${e.txHash}-${e.logIndex}`} className="flex justify-between gap-4 border-b border-border pb-2 last:border-0"><span>{describeEvent(e)}</span><span className="shrink-0 text-muted-foreground">{e.timestamp ? formatDateTime(e.timestamp) : `block ${e.blockNumber}`}</span></li>)}</ul>
        </Section>
      )}
      <div className="hidden"><AddressLink address={model.address} /></div>
      {tx.dialog}
    </div>
  );
}
