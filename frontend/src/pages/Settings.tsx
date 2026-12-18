import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Notice, PageHeader, Row, Section } from "@/components/common/parts";
import { API_URL, CHAIN_ID, FACTORIES, IPFS_API_URL, IPFS_GATEWAY_URL, NETWORK_NAME, RPC_URL } from "@/contracts/config";
import { useSession } from "@/hooks/useSession";
import { api, ApiError } from "@/services/api";
import { shortAddress } from "@/utils/format";

export default function Settings() {
  const s = useSession();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ kind: "info" | "destructive"; text: string } | null>(null);
  const signedIn = s.status === "signed-in" && !s.mismatch;

  const prefs = useQuery({ queryKey: ["prefs", s.address], enabled: signedIn, queryFn: () => api.getPreferences() });

  // Confirm an e-mail address when arriving from the verification link (?verify=token) while signed in.
  const token = params.get("verify");
  useEffect(() => {
    if (!token || !signedIn) return;
    api.confirmEmail(token)
      .then(() => { setMsg({ kind: "info", text: "E-mail address confirmed." }); void qc.invalidateQueries({ queryKey: ["prefs"] }); })
      .catch((e) => setMsg({ kind: "destructive", text: e instanceof ApiError ? e.message : "Could not confirm the e-mail address." }))
      .finally(() => { params.delete("verify"); setParams(params, { replace: true }); });
  }, [token, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "info", text: ok }); await qc.invalidateQueries({ queryKey: ["prefs"] }); }
    catch (e) { setMsg({ kind: "destructive", text: e instanceof ApiError ? e.message : "Something went wrong." }); }
  };

  const p = prefs.data;
  const toggle = (key: "enableReminders" | "enableLifecycle" | "enableClaims") => p && act(() => api.putPreferences({ enableReminders: p.enableReminders, enableLifecycle: p.enableLifecycle, enableClaims: p.enableClaims, [key]: !p[key] }), "Preferences saved.");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Notifications are a best-effort courtesy. They never change anything on-chain and are never a substitute for checking in." />
      {msg && <Notice variant={msg.kind}>{msg.text}</Notice>}
      {token && !signedIn && <Notice variant="warning">Sign in with the same wallet to finish confirming your e-mail address.</Notice>}

      <Section title="Account">
        {s.status === "loading" && <p className="text-sm text-muted-foreground">Checking session…</p>}
        {!s.backendAvailable && <Notice variant="warning">The service is not reachable. Sign-in, notifications and indexed history are unavailable; everything on-chain still works.</Notice>}
        {s.status === "signed-in" ? (
          <div className="space-y-3">
            <Row label="Signed in as">{s.address}</Row>
            {s.mismatch && <Notice variant="warning">This session belongs to a different wallet than the one connected.</Notice>}
            <Button variant="outline" onClick={() => void s.signOut()}>Sign out</Button>
          </div>
        ) : s.status !== "loading" && <p className="text-sm text-muted-foreground">Not signed in. Use <a className="text-primary underline" href="/connect">Connect</a> to sign in.</p>}
      </Section>

      <Section title="E-mail notifications" description="Reminders and lifecycle notices. An address is used only after you confirm it from a link sent to it.">
        {!signedIn && <p className="text-sm text-muted-foreground">Sign in to manage notifications.</p>}
        {signedIn && prefs.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {signedIn && p && (
          <div className="space-y-4">
            <Row label="Address">{p.email ? `${p.email} (${p.emailVerified ? "confirmed" : "waiting for confirmation"})` : "None"}</Row>
            <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); void act(() => api.requestEmail(email), "A confirmation link was sent, if e-mail delivery is configured."); setEmail(""); }}>
              <div className="flex-1 space-y-1.5"><Label htmlFor="email">{p.email ? "Change e-mail address" : "E-mail address"}</Label><Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <Button type="submit" disabled={!email}>Send confirmation</Button>
              {p.email && <Button type="button" variant="outline" onClick={() => void act(() => api.deleteEmail(), "E-mail address removed.")}>Remove</Button>}
            </form>
            <div className="space-y-2 text-sm">
              {([["enableReminders", "Check-in reminders"], ["enableLifecycle", "Warning, grace, guardian review and final challenge notices"], ["enableClaims", "Execution and claim notices"]] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={p[key]} onChange={() => void toggle(key)} /> {label}</label>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Application configuration" description="Read-only. Set through environment variables at build time.">
        <Row label="Network">{NETWORK_NAME} (chain {CHAIN_ID})</Row>
        <Row label="RPC">{RPC_URL ? "Configured" : "Not set (uses your wallet's provider)"}</Row>
        <Row label="Service">{API_URL}</Row>
        <Row label="IPFS">{IPFS_API_URL && IPFS_GATEWAY_URL ? "Configured" : "Not configured"}</Row>
        {FACTORIES.length === 0 ? <Row label="Factories">None configured</Row> : FACTORIES.map((f) => <Row key={f.address} label={f.label}>{shortAddress(f.address)}{f.registry ? ` · registry ${shortAddress(f.registry)}` : ""}</Row>)}
      </Section>
    </div>
  );
}
