import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AddressLink, PageHeader, ProfileBadge, Row, Section, Stat, StageBadge, Notice } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { DurationInput, type Unit } from "@/components/common/DurationInput";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { FinalizeDialog } from "@/features/finalize/FinalizeDialog";
import { useGuardianApprovals } from "@/hooks/data";
import { DAY, formatDateTime, formatDuration, formatUnitsStr } from "@/utils/format";
import { STAGE, timelineOf } from "@/utils/stage";
import { validateTimings } from "@/utils/validation";

export default function MyVault() {
  return <VaultFrame>{(ctx) => <Overview {...ctx} />}</VaultFrame>;
}

function Overview({ model, viewer, now, stageInfo, readOnly, factory }: VaultCtx) {
  const tx = useTxFlow();
  const c = useSignerContracts();
  const approvals = useGuardianApprovals(model);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const addr = model.address;
  const tl = timelineOf({ ...model, ...model.timings });
  const remaining = model.deadline - now;
  const canConfigure = viewer.isOwner && !readOnly && (model.stage === STAGE.ACTIVE || model.stage === STAGE.WARNING);
  const alreadyApproved = viewer.address ? approvals.data?.get(viewer.address.toLowerCase()) === true : false;

  const ownerPlan = (title: string, fn: "checkIn" | "cancelInheritance", effect: string[]) => () =>
    tx.start({
      title, to: addr,
      details: [{ label: "Current stage", value: stageInfo.title }],
      consequences: effect,
      estimate: async () => (await c.vault(addr))[fn].estimateGas(),
      send: async () => (await c.vault(addr))[fn](),
    });

  const advance = () =>
    tx.start({
      title: "Record the current stage", to: addr,
      details: [{ label: "Derived stage", value: stageInfo.title }],
      consequences: ["Anyone can do this. It only records the stage in the vault's log. It never changes who is entitled to anything and is never required for correctness."],
      estimate: async () => (await c.vault(addr)).advance.estimateGas(),
      send: async () => (await c.vault(addr)).advance(),
    });

  const approve = () =>
    tx.start({
      title: "Approve the inheritance review", to: addr,
      details: [{ label: "Review round", value: model.reviewRound.toString() }, { label: "Approvals so far", value: `${model.approvals} of ${model.threshold}` }],
      danger: true,
      consequences: ["You confirm that you have good reason to believe the owner cannot act.", "Your approval counts only in this review round and is discarded if the owner checks in.", "Guardians can only approve. You cannot move any assets."],
      estimate: async () => (await c.vault(addr)).approve.estimateGas(model.reviewRound),
      send: async () => (await c.vault(addr)).approve(model.reviewRound),
    });

  const showAdvance = !readOnly && model.recordedStage !== model.stage;
  const showApprove = !readOnly && viewer.isGuardian && model.stage === STAGE.GUARDIAN_REVIEW && model.guardianConfigValid && !alreadyApproved;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vault overview"
        description={<span className="flex flex-wrap items-center gap-2"><AddressLink address={addr} full /><ProfileBadge profile={model.profile} /></span>}
        actions={<StageBadge stage={model.stage} severity={stageInfo.severity} />}
      />

      <Section title={`Stage: ${stageInfo.title}`} description="Derived by the contract from the stored timestamps. This page never guesses.">
        <div className="space-y-3 text-sm">
          <p><span className="font-medium">Why:</span> {stageInfo.trigger}</p>
          <p><span className="font-medium">What happens next:</span> {stageInfo.next}</p>
          <p><span className="font-medium">Can the owner still recover?</span> {stageInfo.ownerCanRecover ? "Yes, with a check-in" + (model.stage >= STAGE.GUARDIAN_REVIEW ? " or by cancelling." : ".") : "No. The vault has been executed."}</p>
          <p><span className="font-medium">Guardian approval pending?</span> {stageInfo.guardianApprovalPending ? `Yes (${model.approvals} of ${model.threshold})` : "No"}</p>
          <p><span className="font-medium">Can beneficiaries claim?</span> {stageInfo.beneficiariesCanClaim ? "Yes" : "Not yet"}</p>
        </div>
        {!model.executed && (
          <ul className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <li>Warning starts: {formatDateTime(tl.warningStart)}</li>
            <li>Check-in deadline: {formatDateTime(tl.deadline)}</li>
            <li>Grace ends: {formatDateTime(tl.graceEnd)}</li>
            <li>Final challenge ends: {tl.challengeEnd ? formatDateTime(tl.challengeEnd) : "set when guardian quorum is reached"}</li>
          </ul>
        )}
      </Section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Last check-in" value={formatDateTime(model.lastCheckIn)} />
        <Stat label="Next deadline" value={model.executed ? "—" : remaining > 0 ? formatDuration(remaining) : "Passed"} hint={formatDateTime(model.deadline)} />
        <Stat label="ETH balance" value={`${formatUnitsStr(model.ethBalance, 18)} ETH`} />
        <Stat label="Tokens" value={model.tokens.length} hint="allowlisted" />
        <Stat label="Beneficiaries" value={model.beneficiaries.length} />
        <Stat label="Guardians" value={model.guardians.length} hint={model.guardians.length ? `threshold ${model.threshold}` : "none configured"} />
        <Stat label="Quorum" value={model.guardians.length === 0 ? "n/a" : model.quorumReachedAt > 0 ? "Reached" : `${model.approvals}/${model.threshold}`} hint={`review round ${model.reviewRound.toString()}`} />
        <Stat label="Owner" value={<AddressLink address={model.owner} />} />
      </div>

      <Section title="Actions" description="Only actions valid for this stage and your wallet are shown.">
        {readOnly && <Notice variant="info">Connect the right wallet on the right network to act on this vault. It must also be a vault from a recognised factory.</Notice>}
        <div className="flex flex-wrap gap-2">
          {viewer.isOwner && !readOnly && !model.executed && <Button onClick={ownerPlan("Check in", "checkIn", ["Resets the check-in timer to now.", "Clears guardian quorum and invalidates every earlier guardian approval.", "Restores the vault to Active from any stage before execution."])}>Check in</Button>}
          {viewer.isOwner && !readOnly && model.stage >= STAGE.GUARDIAN_REVIEW && !model.executed && <Button variant="outline" onClick={ownerPlan("Cancel inheritance", "cancelInheritance", ["Stops the inheritance process and returns the vault to Active.", "Resets the timer and invalidates all guardian approvals.", "Possible only until the vault is finalized."])}>Cancel inheritance</Button>}
          {showApprove && <Button variant="destructive" onClick={approve}>Approve review (guardian)</Button>}
          {showAdvance && <Button variant="outline" onClick={advance}>Record current stage</Button>}
          {!readOnly && model.stage === STAGE.CLAIMABLE && <Button variant="destructive" onClick={() => setFinalizeOpen(true)}>Finalize (irreversible)…</Button>}
          {model.executed && viewer.isBeneficiary && <Button asChild><Link to={`/vault/${addr}/assets`}>Claim your allocation</Link></Button>}
          {!viewer.isOwner && !viewer.isGuardian && !viewer.isBeneficiary && !model.executed && model.stage !== STAGE.CLAIMABLE && <p className="text-sm text-muted-foreground">No actions available for this wallet at this stage.</p>}
        </div>
        {model.stage === STAGE.CLAIMABLE && !model.executed && (
          <div className="mt-4"><Notice variant="warning" title="Race between recovery and finalization">Anyone can finalize now. If the owner submits a check-in at the same time, whichever transaction is mined first decides the outcome. Finalization cannot be undone.</Notice></div>
        )}
      </Section>

      {canConfigure && <TimingsEditor ctx={{ model, viewer, now, stageInfo, readOnly, factory, refetch: () => undefined }} onStart={tx.start} />}

      <Section title="Configured timings">
        <Row label="Check-in interval">{formatDuration(model.timings.checkInInterval)}</Row>
        <Row label="Warning window">{formatDuration(model.timings.warningWindow)}</Row>
        <Row label="Grace period">{formatDuration(model.timings.gracePeriod)}</Row>
        <Row label="Final challenge period">{formatDuration(model.timings.challengePeriod)}</Row>
      </Section>

      <FinalizeDialog model={model} open={finalizeOpen} onOpenChange={setFinalizeOpen} />
      {tx.dialog}
    </div>
  );
}

function TimingsEditor({ ctx, onStart }: { ctx: VaultCtx; onStart: ReturnType<typeof useTxFlow>["start"] }) {
  const { model } = ctx;
  const c = useSignerContracts();
  const [t, setT] = useState({ i: model.timings.checkInInterval, w: model.timings.warningWindow, g: model.timings.gracePeriod, c: model.timings.challengePeriod });
  const units: Unit[] = model.profile === "DEMO" ? ["minutes", "hours", "days"] : ["days"];
  const errors = validateTimings({ checkInInterval: t.i, warningWindow: t.w, gracePeriod: t.g, challengePeriod: t.c }, model.bounds);
  const next = { checkInInterval: BigInt(t.i), warningWindow: BigInt(t.w), gracePeriod: BigInt(t.g), challengePeriod: BigInt(t.c) };

  return (
    <Section title="Change timings" description="Allowed only while Active or in Warning. Saving also counts as a check-in: the timer restarts from now.">
      <div className="grid gap-4 sm:grid-cols-2">
        <DurationInput id="t-i" label="Check-in interval" seconds={t.i} allowed={units} onChange={(v) => setT((s) => ({ ...s, i: v }))} />
        <DurationInput id="t-w" label="Warning window" seconds={t.w} allowed={units} onChange={(v) => setT((s) => ({ ...s, w: v }))} />
        <DurationInput id="t-g" label="Grace period" seconds={t.g} allowed={units} onChange={(v) => setT((s) => ({ ...s, g: v }))} />
        <DurationInput id="t-c" label="Final challenge" seconds={t.c} allowed={units} onChange={(v) => setT((s) => ({ ...s, c: v }))} />
      </div>
      {errors.length > 0 && <div className="mt-4"><Notice variant="destructive"><ul className="ml-4 list-disc">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice></div>}
      <div className="mt-4">
        <Button disabled={errors.length > 0} onClick={() => onStart({
          title: "Update timings", to: model.address,
          details: [{ label: "Check-in interval", value: formatDuration(t.i) }, { label: "Warning window", value: formatDuration(t.w) }, { label: "Grace period", value: formatDuration(t.g) }, { label: "Final challenge", value: formatDuration(t.c) }],
          consequences: ["Replaces all four timings at once.", "Restarts the check-in timer from now."],
          estimate: async () => (await c.vault(model.address)).setTimings.estimateGas(next),
          send: async () => (await c.vault(model.address)).setTimings(next),
        })}>Review and save</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Limits for this vault's profile: minimum interval {formatDuration(model.bounds.minInterval)}; maximum {3650 * DAY / DAY} days.</p>
    </Section>
  );
}
