import { Link } from "react-router-dom";
import { Clock, ShieldCheck, Users, Vault } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/common/parts";

const steps = [
  ["Active", "You create a vault with beneficiaries and check in regularly. Each check-in restarts the timer."],
  ["Warning", "The deadline is close. You can still check in at any time."],
  ["Grace period", "The deadline passed. A check-in now restores everything instantly."],
  ["Claimable", "The grace period ended. Listed beneficiaries can claim their ETH share from the Claim Assets page."],
  ["Executed", "The first claim snapshots the vault balance. Remaining beneficiaries can still claim their share."],
];

const faqs: [string, string][] = [
  ["Does a missed check-in prove I am dead?", "No. Inactivity is not proof of death, incapacity or consent. The protocol only checks that the timing conditions you configured were met."],
  ["Who controls my assets?", "You do, through your own MetaMask wallet, until a beneficiary claims after the grace period expires."],
  ["How do beneficiaries claim?", "Beneficiaries connect their MetaMask wallet to the Claim Assets page (or open the claim link you share) and click Claim ETH once the vault is Claimable."],
  ["Is it audited?", "No. This software is for Ethereum Sepolia testnet demonstration and has not been independently audited."],
];

export default function Landing() {
  return (
    <div className="space-y-16">
      <section className="py-10 text-center sm:py-16">
        <p className="mb-3 text-sm font-medium uppercase tracking-widest text-primary">Programmable inheritance</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-semibold sm:text-5xl">Your Digital Legacy. Protected Beyond Tomorrow.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">A programmable inheritance protocol on Ethereum Sepolia that helps ensure your digital assets reach the people you trust.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg"><Link to="/connect">Connect wallet</Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/claim">Claim assets</Link></Button>
        </div>
        <div className="mx-auto mt-8 max-w-2xl text-left"><Notice variant="warning" title="Sepolia testnet software">Not independently audited. Built for Ethereum Sepolia testnet demonstration.</Notice></div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          [Vault, "Create & fund a vault", "Deposit Sepolia ETH into your own vault created directly from MetaMask."],
          [Users, "Direct beneficiaries", "Assign one or multiple beneficiary addresses and exact percentage shares at vault creation."],
          [Clock, "Check-ins & direct claim", "Warning and grace periods protect against missed check-ins; beneficiaries claim directly with MetaMask."],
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

      <section className="grid gap-4 md:grid-cols-2">
        <Card><CardHeader><ShieldCheck className="h-6 w-6 text-primary" /><CardTitle>On-chain enforcement</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-muted-foreground"><p>The smart contract alone enforces check-in timers and beneficiary shares. Only a listed beneficiary wallet can claim its allocated ETH.</p></CardContent></Card>
        <Card><CardHeader><Users className="h-6 w-6 text-primary" /><CardTitle>Dedicated Claim Assets view</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-muted-foreground"><p>When a beneficiary connects MetaMask, the Claim Assets page automatically finds vaults naming them and lets them claim in one transaction.</p></CardContent></Card>
      </section>

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="mb-3 text-xl font-semibold">How to test in 2 minutes</h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Connect MetaMask (Wallet A) on <strong className="text-foreground">Sepolia Testnet</strong>.</li>
          <li>Open <Link to="/create" className="text-primary hover:underline">Create vault</Link>, choose the <strong className="text-foreground">Test</strong> profile (60s interval, 15s warning, 30s grace), add Wallet B as beneficiary (100%), and deposit 0.001 ETH.</li>
          <li>Wait ~90 seconds without checking in until the vault status becomes <strong className="text-foreground">Claimable</strong>.</li>
          <li>Switch MetaMask to Wallet B, open <Link to="/claim" className="text-primary hover:underline">Claim assets</Link>, and click <strong className="text-foreground">Claim ETH</strong>.</li>
        </ol>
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
