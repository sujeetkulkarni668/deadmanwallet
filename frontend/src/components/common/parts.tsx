import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, ShieldAlert, Copy, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/cn";
import { getReadProvider } from "@/contracts/simpleClient";
import { explorerAddress, explorerTx } from "@/contracts/config";
import { formatUnitsStr, shortAddress } from "@/utils/format";
import { STAGE_LABEL, type Severity } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

export const explorerLinkNote = "Opens in Sepolia Etherscan";

export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function useWalletEthBalance(): string | null {
  const w = useWallet();
  const provider = getReadProvider(w.browserProvider);
  const q = useQuery({
    queryKey: ["wallet-eth-balance", w.address],
    enabled: Boolean(provider && w.address),
    queryFn: async () => provider!.getBalance(w.address!),
    refetchInterval: 15_000,
  });
  return q.data !== undefined ? `${formatUnitsStr(q.data, 18, 4)} ETH` : null;
}

export function StageProgress({ stage }: { stage: number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STAGE_LABEL.map((label, idx) => {
          const done = idx < stage;
          const active = idx === stage;
          return (
            <div key={label} className="flex flex-col gap-1.5">
              <div
                className={`h-1.5 rounded-full ${
                  active ? "bg-primary" : done ? "bg-primary/60" : "bg-secondary"
                }`}
              />
              <span
                className={`text-xs ${
                  active ? "font-semibold text-primary" : done ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {idx + 1}. {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border py-2.5 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="break-all text-sm sm:text-right">{children}</span>
    </div>
  );
}

export function AddressLink({ address, label, full }: { address: string; label?: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1.5">
      <a className="inline-flex items-center gap-1 font-mono text-primary hover:underline" href={explorerAddress(address)} target="_blank" rel="noreferrer noopener" title={address}>
        {label ?? (full ? address : shortAddress(address))}
        <ExternalLink className="h-3 w-3" aria-hidden />
      </a>
      <button
        type="button"
        aria-label="Copy address"
        title="Copy address"
        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
        onClick={() => {
          void navigator.clipboard.writeText(address);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
      </button>
    </span>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a
      className="inline-flex items-center gap-1.5 font-mono text-sm text-primary hover:underline"
      href={explorerTx(hash)}
      target="_blank"
      rel="noreferrer noopener"
      title={hash}
    >
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{label ? `${label} (${shortAddress(hash, 8, 6)})` : shortAddress(hash, 10, 6)}</span>
    </a>
  );
}

const severityVariant: Record<Severity, "default" | "warning" | "destructive" | "muted"> = { ok: "default", attention: "warning", critical: "destructive", final: "destructive" };

export function StageBadge({ stage, severity }: { stage: number; severity: Severity }) {
  return <Badge variant={severityVariant[severity]}>{STAGE_LABEL[stage] ?? "Unknown"}</Badge>;
}

export function ProfileBadge({ profile }: { profile: string }) {
  return profile === "DEMO" ? <Badge variant="warning">DEMO</Badge> : <Badge variant="muted">{profile === "PRODUCTION" ? "Production profile" : "Unknown profile"}</Badge>;
}

/** Shown on every page of a demo vault so test timings can never be mistaken for production settings. */
export function DemoBanner() {
  return (
    <Alert variant="warning" className="mb-6">
      <AlertTitle>DEMO vault: test timings, not production security</AlertTitle>
      <p>This vault was created by the demo factory with timings measured in minutes so the lifecycle can be shown quickly. Do not treat it as a production configuration, and do not rely on it for real assets.</p>
    </Alert>
  );
}

export function UnverifiedBanner() {
  return (
    <Alert variant="destructive" className="mb-6">
      <AlertTitle className="flex items-center gap-2"><ShieldAlert className="h-4 w-4" /> Unrecognised vault</AlertTitle>
      <p>This address was not created by a vault factory this app recognises. It may have weaker rules or malicious behaviour. Actions are disabled. Do not send it any assets.</p>
    </Alert>
  );
}

export function Notice({ children, variant = "default", title }: { children: ReactNode; variant?: "default" | "info" | "warning" | "destructive"; title?: string }) {
  return (
    <Alert variant={variant}>
      {title && <AlertTitle>{title}</AlertTitle>}
      <div className={cn(title && "mt-1")}>{children}</div>
    </Alert>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-8 text-center">
      <div className="font-medium">{title}</div>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingBlock({ label = "Loading from the chain…" }: { label?: string }) {
  return <div role="status" className="animate-pulse rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">{label}</div>;
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Notice variant="destructive" title="Could not load this">
      <p>{message}</p>
      {onRetry && <button className="mt-2 text-sm underline" onClick={onRetry}>Try again</button>}
    </Notice>
  );
}

export function VaultLink({ address, children }: { address: string; children: ReactNode }) {
  return <Link className="text-primary hover:underline" to={`/vault/${address}`}>{children}</Link>;
}
