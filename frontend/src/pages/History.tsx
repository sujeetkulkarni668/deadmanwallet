import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorBlock, LoadingBlock, Notice, PageHeader, Section, TxLink } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { useVaultEvents } from "@/hooks/data";
import { describeError } from "@/utils/errors";
import { categoryOf, describeEvent, type EventCategory, type HistoryEvent } from "@/utils/events";
import { formatDateTime, formatUnitsStr } from "@/utils/format";

export default function History() {
  return <VaultFrame>{(ctx) => <Page {...ctx} />}</VaultFrame>;
}

const FILTERS: [EventCategory | "all", string][] = [
  ["all", "All"], ["deposit", "Deposits"], ["withdrawal", "Withdrawals"], ["check-in", "Check-ins"], ["guardian", "Guardian approvals"], ["execution", "Execution and claims"], ["configuration", "Configuration"],
];

function Page({ model }: VaultCtx) {
  const q = useVaultEvents(model.address);
  const [filter, setFilter] = useState<EventCategory | "all">("all");
  const ZERO = "0x0000000000000000000000000000000000000000";

  const amountOf = (e: HistoryEvent): string | null => {
    if (!["Deposited", "Withdrawn", "Claimed"].includes(e.name)) return null;
    const raw = e.args.amount;
    if (typeof raw !== "string" && typeof raw !== "number") return null;
    const asset = String(e.args.asset ?? ZERO).toLowerCase();
    const token = model.tokens.find((t) => t.address.toLowerCase() === asset);
    if (asset === ZERO) return `${formatUnitsStr(BigInt(raw), 18)} ETH`;
    return token ? `${formatUnitsStr(BigInt(raw), token.decimals)} ${token.symbol}` : `${String(raw)} (raw units)`;
  };

  const events = (q.data?.events ?? []).filter((e) => filter === "all" || categoryOf(e.name) === filter);

  return (
    <div className="space-y-6">
      <PageHeader title="Transaction history" description="Every event this vault has emitted, with the transaction that caused it." />
      {q.data?.note && <Notice variant="warning">{q.data.note}</Notice>}
      {q.data && q.data.source === "backend" && <p className="text-xs text-muted-foreground">Indexed by the DeadMan's Wallet service. The chain is the source of truth; the explorer links let you check any row.</p>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
        {FILTERS.map(([key, label]) => <Button key={key} size="sm" variant={filter === key ? "default" : "outline"} onClick={() => setFilter(key)}>{label}</Button>)}
      </div>

      <Section title={`${events.length} event${events.length === 1 ? "" : "s"}`}>
        {q.isPending && <LoadingBlock label="Loading history…" />}
        {q.isError && <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />}
        {q.data && events.length === 0 && <EmptyState title="No events to show">{filter === "all" ? "Nothing has happened on this vault yet, or the history source did not cover it." : "No events in this category."}</EmptyState>}
        <ul className="divide-y divide-border">
          {events.map((e) => (
            <li key={`${e.txHash}-${e.logIndex}`} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div>{describeEvent(e)}</div>
                {amountOf(e) && <div className="text-muted-foreground">Amount: {amountOf(e)}</div>}
                <div className="mt-1 text-xs text-muted-foreground">{e.name} · block {e.blockNumber}{e.timestamp ? ` · ${formatDateTime(e.timestamp)}` : ""}</div>
              </div>
              <div className="shrink-0 text-xs"><TxLink hash={e.txHash} /></div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
