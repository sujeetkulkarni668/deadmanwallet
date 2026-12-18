import { Notice, PageHeader, Row, Section, AddressLink, ProfileBadge } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { CHAIN_ID, NETWORK_NAME } from "@/contracts/config";
import { useVaultEvents } from "@/hooks/data";
import { SECURITY_EVENTS, describeEvent } from "@/utils/events";
import { formatDateTime, formatDuration } from "@/utils/format";
import { KNOWN_LIMITATIONS, securityWarnings } from "@/utils/warnings";

export default function SecurityCenter() {
  return <VaultFrame>{(ctx) => <Page {...ctx} />}</VaultFrame>;
}

function Page({ model, factory, stageInfo }: VaultCtx) {
  const events = useVaultEvents(model.address);
  const verified = factory !== null;
  const warnings = securityWarnings({
    verified, profile: model.profile, stage: model.stage, executed: model.executed,
    beneficiaryBps: model.beneficiaries.map((b) => b.bps), guardianCount: model.guardians.length, guardianConfigValid: model.guardianConfigValid,
    tokens: model.tokens.map((t) => ({ symbol: t.symbol, allowlisted: t.allowlisted, status: t.status })),
  });
  const recent = (events.data?.events ?? []).filter((e) => SECURITY_EVENTS.has(e.name)).slice(0, 10);

  return (
    <div className="space-y-6">
      <PageHeader title="Security center" description="What the contract guarantees, what is configured, and what could go wrong." />

      <Section title="Warnings and notices">
        {warnings.length === 0 ? <p className="text-sm text-muted-foreground">Nothing needs attention right now. That is not a guarantee of safety.</p> : (
          <div className="space-y-3">{warnings.map((w) => <Notice key={w.title} variant={w.level === "critical" ? "destructive" : w.level === "warning" ? "warning" : "info"} title={w.title}>{w.detail}</Notice>)}</div>
        )}
      </Section>

      <Section title="Vault">
        <Row label="Contract address"><AddressLink address={model.address} full /></Row>
        <Row label="Owner"><AddressLink address={model.owner} full /></Row>
        <Row label="Factory">{factory ? <><AddressLink address={factory.address} /> <span className="text-muted-foreground">(recognised)</span></> : <span className="text-destructive">Not recognised</span>}</Row>
        <Row label="Profile"><ProfileBadge profile={model.profile} /></Row>
        <Row label="Connected network">{NETWORK_NAME} (chain {CHAIN_ID})</Row>
        <Row label="Current stage">{stageInfo.title}: {stageInfo.trigger}</Row>
      </Section>

      <Section title="Configuration">
        <Row label="Guardian quorum">{model.guardians.length === 0 ? "No guardians" : `${model.threshold} of ${model.guardians.length} (this round: ${model.approvals}${model.quorumReachedAt > 0 ? `, reached ${formatDateTime(model.quorumReachedAt)}` : ""})`}</Row>
        <Row label="Check-in interval">{formatDuration(model.timings.checkInInterval)}</Row>
        <Row label="Warning window">{formatDuration(model.timings.warningWindow)}</Row>
        <Row label="Grace period">{formatDuration(model.timings.gracePeriod)}</Row>
        <Row label="Final challenge">{formatDuration(model.timings.challengePeriod)}</Row>
        <Row label="Profile minimums">interval {formatDuration(model.bounds.minInterval)}, warning {formatDuration(model.bounds.minWarning)}, grace {formatDuration(model.bounds.minGrace)}, challenge {formatDuration(model.bounds.minChallenge)}</Row>
        <Row label="Administrator">None. The vault has no admin, no upgrade path and no emergency withdrawal.</Row>
        <Row label="Guardian powers">Approve a review only. They cannot move assets.</Row>
      </Section>

      <Section title="Recent security events">
        {events.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {events.isError && <Notice variant="warning">History is unavailable right now.</Notice>}
        {events.data && recent.length === 0 && <p className="text-sm text-muted-foreground">No security-relevant events found{events.data.source === "chain" ? " in the recent blocks that were searched" : ""}.</p>}
        <ul className="space-y-2 text-sm">{recent.map((e) => <li key={`${e.txHash}-${e.logIndex}`} className="flex justify-between gap-4 border-b border-border pb-2 last:border-0"><span>{describeEvent(e)}</span><span className="shrink-0 text-muted-foreground">{e.timestamp ? formatDateTime(e.timestamp) : `block ${e.blockNumber}`}</span></li>)}</ul>
      </Section>

      <Section title="What this protocol cannot do" description="Read this before trusting it with anything of value.">
        <ul className="ml-4 list-disc space-y-1.5 text-sm">{KNOWN_LIMITATIONS.map((l) => <li key={l}>{l}</li>)}</ul>
      </Section>
    </div>
  );
}
