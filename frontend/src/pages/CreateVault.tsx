import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Interface } from "ethers";
import { Button } from "@/components/ui/button";
import { Notice, PageHeader, Section } from "@/components/common/parts";
import { DurationInput, type Unit } from "@/components/common/DurationInput";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { FACTORIES, type FactoryInfo } from "@/contracts/config";
import { FACTORY_ABI } from "@/contracts/abi.generated";
import { useFactory } from "@/hooks/data";
import { DAY, formatDuration } from "@/utils/format";
import { validateTimings } from "@/utils/validation";
import { useWallet } from "@/wallet/WalletContext";

const DEFAULTS = { PRODUCTION: { i: 30 * DAY, w: 3 * DAY, g: 14 * DAY, c: 7 * DAY }, DEMO: { i: 300, w: 60, g: 120, c: 120 } } as const;

export default function CreateVault() {
  const wallet = useWallet();
  const navigate = useNavigate();
  const c = useSignerContracts();
  const tx = useTxFlow();
  const production = FACTORIES.find((f) => f.profile === "PRODUCTION") ?? null;
  const demo = FACTORIES.find((f) => f.profile === "DEMO") ?? null;
  const [useDemo, setUseDemo] = useState(false);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const factory: FactoryInfo | null = useDemo ? demo : production ?? demo;
  const profile = factory?.profile ?? "PRODUCTION";
  const model = useFactory(factory);

  const [t, setT] = useState({ ...DEFAULTS.PRODUCTION });
  const [key, setKey] = useState("PRODUCTION");
  if (key !== profile) { setKey(profile); setT({ ...DEFAULTS[profile] }); }

  const units: Unit[] = profile === "DEMO" ? ["minutes", "seconds"] : ["days"];
  const errors = useMemo(
    () => (model.data ? validateTimings({ checkInInterval: t.i, warningWindow: t.w, gracePeriod: t.g, challengePeriod: t.c }, model.data.bounds) : []),
    [t, model.data],
  );
  const canCreate = wallet.status === "connected" && !wallet.wrongNetwork && factory !== null && model.isSuccess && errors.length === 0 && (profile !== "DEMO" || confirmDemo);

  const create = () => {
    if (!factory) return;
    const timings = { checkInInterval: BigInt(t.i), warningWindow: BigInt(t.w), gracePeriod: BigInt(t.g), challengePeriod: BigInt(t.c) };
    tx.start({
      title: "Create vault",
      to: factory.address,
      details: [
        { label: "Profile", value: factory.label },
        { label: "Owner", value: wallet.address ?? "" },
        { label: "Check-in interval", value: formatDuration(t.i) },
        { label: "Warning window", value: formatDuration(t.w) },
        { label: "Grace period", value: formatDuration(t.g) },
        { label: "Final challenge", value: formatDuration(t.c) },
      ],
      consequences: ["Creates a new vault that only your wallet can control.", "Beneficiaries, guardians and assets are configured afterwards.", "The vault has no administrator and cannot be upgraded."],
      estimate: async () => (await c.factory(factory.address)).createVault.estimateGas(timings),
      send: async () => (await c.factory(factory.address)).createVault(timings),
      onConfirmed: (receipt) => {
        const iface = new Interface(FACTORY_ABI);
        for (const log of receipt.logs) {
          try {
            const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
            if (parsed?.name === "VaultCreated") { navigate(`/vault/${String(parsed.args.vault)}`); return; }
          } catch { /* not a factory event */ }
        }
        navigate("/dashboard");
      },
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Create a vault" description="A vault is a small contract only you control. You can change everything except ownership and the profile while the vault is Active or in Warning." />
      {FACTORIES.length === 0 && <Notice variant="destructive" title="No factory configured">Set VITE_PRODUCTION_FACTORY (and optionally VITE_DEMO_FACTORY) after deploying the contracts.</Notice>}
      {wallet.status !== "connected" && <Notice variant="info">Connect your wallet to create a vault.</Notice>}

      {demo && production && (
        <Section title="Profile" description="Production is the default. Test uses timings in minutes or seconds and is only applicable for testing.">
          <div className="flex flex-wrap gap-2">
            <Button variant={!useDemo ? "default" : "outline"} onClick={() => { setUseDemo(false); setConfirmDemo(false); }}>Production</Button>
            <Button variant={useDemo ? "default" : "outline"} onClick={() => setUseDemo(true)}>Test</Button>
          </div>
        </Section>
      )}
      {profile === "DEMO" && (
        <Notice variant="warning" title="Test profile">
          All timings (check-in interval, warning window, grace period, and final challenge) are in minutes or seconds. This is only applicable for testing and is not a production security configuration.
          <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-1" checked={confirmDemo} onChange={(e) => setConfirmDemo(e.target.checked)} /><span>I understand this is a Test vault with short test timings.</span></label>
        </Notice>
      )}

      <Section title="Check-in timings" description={model.data ? `Minimums for this profile: interval ${formatDuration(model.data.bounds.minInterval)}, warning ${formatDuration(model.data.bounds.minWarning)}, grace ${formatDuration(model.data.bounds.minGrace)}, challenge ${formatDuration(model.data.bounds.minChallenge)}. Maximum 3650 days each.` : "Reading the minimums from the factory…"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <DurationInput key={`i-${profile}`} id="interval" label="Check-in interval" seconds={t.i} allowed={units} onChange={(v) => setT((s) => ({ ...s, i: v }))} hint="How often you promise to check in." />
          <DurationInput key={`w-${profile}`} id="warning" label="Warning window" seconds={t.w} allowed={units} onChange={(v) => setT((s) => ({ ...s, w: v }))} hint="Must be shorter than the interval." />
          <DurationInput key={`g-${profile}`} id="grace" label="Grace period" seconds={t.g} allowed={units} onChange={(v) => setT((s) => ({ ...s, g: v }))} hint="Time after a missed deadline in which guardians cannot act yet." />
          <DurationInput key={`c-${profile}`} id="challenge" label="Final challenge period" seconds={t.c} allowed={units} onChange={(v) => setT((s) => ({ ...s, c: v }))} hint="Your last chance to cancel after guardians approve." />
        </div>
        {errors.length > 0 && <div className="mt-4"><Notice variant="destructive"><ul className="ml-4 list-disc">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice></div>}
        <div className="mt-6"><Button disabled={!canCreate} onClick={create}>Review and create vault</Button></div>
      </Section>
      {tx.dialog}
    </div>
  );
}
