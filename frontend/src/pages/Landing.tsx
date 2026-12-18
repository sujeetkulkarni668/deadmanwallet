import { Link } from "react-router-dom";
import { Clock, FileLock2, Scale, ShieldCheck, Users, Vault } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/common/parts";

const steps = [
  ["Active", "You check in regularly. Each check-in restarts the timer."],
  ["Warning", "The deadline is close. Reminders are sent (best effort) and you can still check in."],
  ["Grace period", "The deadline passed. A check-in now restores everything instantly."],
  ["Guardian review", "Guardians may approve the review. They can only approve: they can never move your assets."],
  ["Final challenge", "A quorum approved. You still have a full period to check in or cancel."],
  ["Claimable", "The challenge ended. Anyone can finalize. Until then you can still recover."],
  ["Executed", "Balances are snapshotted and beneficiaries claim their shares. This cannot be undone."],
];

const faqs: [string, string][] = [
  ["Does a missed check-in prove I am dead?", "No. Inactivity is not proof of death, incapacity or consent. The protocol only checks that the timing, guardian and challenge conditions you configured were met. It is programmable digital succession, not a legally valid will."],
  ["Who controls my assets?", "You do, through your own wallet, until the vault is finalized. Guardians cannot withdraw or move anything. The service behind this site is not a custodian and cannot finalize, withdraw or change your vault."],
  ["What if I lose my wallet key while I am alive?", "The protocol cannot recover it. Guardians confirm that check-ins stopped; they cannot restore your access. If check-ins stop, the process can run and your beneficiaries can receive the assets. Keep durable backups of your key."],
  ["What can go wrong?", "Guardians can collude; too many lost guardian keys can block progress forever; a beneficiary who loses their key loses their share; unusual tokens can fail their balance check and be stranded. See the Security Center for the full list."],
  ["Is it audited?", "No. This software has not been independently audited. Use test networks until an audit has been completed. Do not deposit funds you cannot afford to lose."],
  ["Is Digital Legacy safe to rely on?", "It is experimental. Documents are encrypted in your browser and only ciphertext leaves it. There is no key release to beneficiaries: you must pass on your recovery kit and passphrase yourself."],
];

export default function Landing() {
  return (
    <div className="space-y-16">
      <section className="py-10 text-center sm:py-16">
        <p className="mb-3 text-sm font-medium uppercase tracking-widest text-primary">Programmable inheritance</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-semibold sm:text-5xl">Your Digital Legacy. Protected Beyond Tomorrow.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">A programmable inheritance protocol that helps ensure your digital assets reach the people you trust.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg"><Link to="/connect">Connect wallet</Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/dashboard">Open dashboard</Link></Button>
        </div>
        <div className="mx-auto mt-8 max-w-2xl text-left"><Notice variant="warning" title="Unaudited, testnet-stage software">Not independently audited. Not for unrestricted mainnet deposits. Inactivity does not prove death or incapacity.</Notice></div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          [Vault, "A vault you control", "Deposit ETH and curated tokens into your own vault, created from your own wallet."],
          [Users, "Beneficiaries and guardians", "Split your estate in exact percentages. Appoint independent guardians who can only approve a review."],
          [Clock, "Check-ins and safeguards", "A warning, a grace period, a guardian quorum and a final challenge period stand between a missed check-in and any payout."],
        ].map(([Icon, title, text]) => {
          const I = Icon as typeof Vault;
          return (
            <Card key={title as string}>
              <CardHeader><I className="h-6 w-6 text-primary" /><CardTitle>{title as string}</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{text as string}</CardContent>
            </Card>
          );
        })}
      </section>

      <section>
        <h2 className="mb-4 text-2xl font-semibold">How it works</h2>
        <ol className="grid gap-3 sm:grid-cols-2">
          {steps.map(([name, text], i) => (
            <li key={name} className="flex gap-3 rounded-lg border border-border bg-card p-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{i + 1}</span>
              <div><div className="font-medium">{name}</div><div className="text-sm text-muted-foreground">{text}</div></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><ShieldCheck className="h-6 w-6 text-primary" /><CardTitle>Security architecture</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-muted-foreground"><p>The smart contract alone decides every transition. There is no admin key, no upgrade path and no emergency withdrawal.</p><p>Claims come from a snapshot taken at finalization and are pulled by each beneficiary.</p></CardContent></Card>
        <Card><CardHeader><FileLock2 className="h-6 w-6 text-primary" /><CardTitle>Digital Legacy (experimental)</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-muted-foreground"><p>Notes and documents are encrypted in your browser (Argon2id and AES-256-GCM). Only ciphertext goes to IPFS; only a hash goes on-chain.</p></CardContent></Card>
        <Card><CardHeader><Scale className="h-6 w-6 text-primary" /><CardTitle>Honest limits</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-muted-foreground"><p>No legal standing. No recovery of lost keys. Guardian collusion and lost quorums remain risks.</p></CardContent></Card>
      </section>

      <section>
        <h2 className="mb-4 text-2xl font-semibold">Frequently asked questions</h2>
        <div className="space-y-2">
          {faqs.map(([q, a]) => (
            <details key={q} className="group rounded-lg border border-border bg-card p-4">
              <summary className="cursor-pointer list-none font-medium">{q}</summary>
              <p className="mt-2 text-sm text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
