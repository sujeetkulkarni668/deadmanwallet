import { useMemo, useState } from "react";
import { Download, FileLock2, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Notice, PageHeader, Section } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { CHAIN_ID, IPFS_API_URL, IPFS_GATEWAY_URL } from "@/contracts/config";
import { legacyAt } from "@/contracts/vault";
import { buildRecoveryKit, downloadDocument, openBundle, prepareBundle, type LegacyFile, type Manifest, type PreparedBundle } from "@/features/legacy/bundle";
import { DecryptionError, KdfUnavailableError, KitError, PassphraseError, MIN_PASSPHRASE_CODEPOINTS, parseKit, serializeKit } from "@/features/legacy/crypto";
import { createKuboClient } from "@/features/legacy/ipfs";
import { useReadProvider } from "@/hooks/data";
import { useSession } from "@/hooks/useSession";
import { api } from "@/services/api";
import { describeError } from "@/utils/errors";
import { shortAddress } from "@/utils/format";
import { STAGE } from "@/utils/stage";

export default function DigitalLegacy() {
  return <VaultFrame>{(ctx) => <Page {...ctx} />}</VaultFrame>;
}

function legacyError(err: unknown): string {
  if (err instanceof PassphraseError) return err.message;
  if (err instanceof DecryptionError) return "Could not decrypt: the passphrase is wrong, or the data or kit was altered.";
  if (err instanceof KitError) return err.message;
  if (err instanceof KdfUnavailableError) return "Argon2id could not run in this browser, so this feature is unavailable. There is deliberately no weaker fallback.";
  return describeError(err);
}

function saveFile(name: string, bytes: BlobPart, mime = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Page({ model, viewer, factory, readOnly }: VaultCtx) {
  const provider = useReadProvider();
  const ipfs = useMemo(() => (IPFS_API_URL && IPFS_GATEWAY_URL ? createKuboClient(IPFS_API_URL, IPFS_GATEWAY_URL) : null), []);
  const registry = factory?.registry ?? null;
  return (
    <div className="space-y-6">
      <PageHeader title="Digital Legacy" description="Encrypted notes and documents for the people you trust. Everything is encrypted in your browser; only ciphertext leaves it." />
      <Notice variant="warning" title="Experimental">
        <ul className="ml-4 list-disc space-y-1">
          <li>There is <strong>no key release</strong>. Beneficiaries cannot open anything automatically. You must give your recovery kit and its passphrase to the people you trust yourself.</li>
          <li>If the kit or the passphrase is lost, <strong>nobody can recover the documents</strong>, including us.</li>
          <li>Anyone who obtains <strong>both</strong> the kit and the passphrase can read everything.</li>
          <li>IPFS keeps data only while it is pinned. Keep your own pin.</li>
        </ul>
      </Notice>
      {!ipfs && <Notice variant="destructive" title="IPFS not configured">Set VITE_IPFS_API_URL (an IPFS node or proxy you control) and VITE_IPFS_GATEWAY_URL. Never put a pinning-service secret in a VITE_ variable.</Notice>}
      {!registry && <Notice variant="warning">No legacy registry is configured for this vault's factory, so commitments cannot be recorded or verified.</Notice>}
      {viewer.isOwner && !readOnly && !model.executed && ipfs && registry && <Create model={model} registry={registry} ipfs={ipfs} />}
      {viewer.isOwner && model.executed && <Notice>The vault is executed. New commitments can no longer be recorded.</Notice>}
      {!viewer.isOwner && <Notice variant="info">Only the owner can create bundles. Anyone holding a kit and its passphrase can open one below.</Notice>}
      {ipfs && <Open model={model} registry={registry} ipfs={ipfs} provider={provider} />}
      <Section title="Backup and recovery instructions">
        <ol className="ml-4 list-decimal space-y-2 text-sm">
          <li>Download the recovery kit file when it is offered. It is encrypted with your passphrase.</li>
          <li>Store the kit in at least two separate places you control (for example an encrypted drive and a safe-deposit box).</li>
          <li>Store the passphrase separately from the kit, for example in a password manager and on paper. Use at least {MIN_PASSPHRASE_CODEPOINTS} characters; a long random phrase is best.</li>
          <li>Tell your trusted people where the kit and the passphrase are. This app cannot do that for you.</li>
          <li>Test recovery now: open the kit below with the passphrase and confirm you can read your documents.</li>
          <li>Pin the encrypted files with your own IPFS node or pinning service so they stay available.</li>
        </ol>
      </Section>
    </div>
  );
}

function Create({ model, registry, ipfs }: { model: VaultCtx["model"]; registry: string; ipfs: ReturnType<typeof createKuboClient> }) {
  const tx = useTxFlow();
  const c = useSignerContracts();
  const provider = useReadProvider();
  const session = useSession();
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [label, setLabel] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [ack, setAck] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const passOk = Array.from(pass.normalize("NFKC")).length >= MIN_PASSPHRASE_CODEPOINTS && pass === pass2;
  const hasContent = note.trim().length > 0 || files.length > 0;
  const busy = step !== null;

  const start = async () => {
    setError(null); setDone(null);
    try {
      setStep("Encrypting in your browser and uploading ciphertext…");
      const items: LegacyFile[] = [];
      if (note.trim()) items.push({ name: "note.txt", mime: "text/plain", bytes: new TextEncoder().encode(note) });
      for (const f of files) items.push({ name: f.name, mime: f.type || "application/octet-stream", bytes: new Uint8Array(await f.arrayBuffer()) });
      const prepared: PreparedBundle = await prepareBundle(items, pass, ipfs);
      setStep("Waiting for you to record the commitment on-chain…");

      tx.start({
        title: "Record Digital Legacy commitment", to: registry,
        details: [{ label: "Vault", value: shortAddress(model.address) }, { label: "Commitment of", value: "the encrypted manifest (a hash only)" }],
        consequences: ["Records only a bound hash on-chain: no document, name, key or link is published.", "It proves which encrypted manifest you committed and when. It does not provide confidentiality or key release."],
        estimate: async () => (await c.legacy(registry)).commit.estimateGas(model.address, prepared.manifestHash),
        send: async () => (await c.legacy(registry)).commit(model.address, prepared.manifestHash),
        onConfirmed: async () => {
          try {
            setStep("Protecting your recovery kit with Argon2id (this can take a few seconds)…");
            const sequence = Number(await legacyAt(provider!, registry).latestSequence(model.address));
            const kit = await buildRecoveryKit(prepared, pass, { chainId: CHAIN_ID, vault: model.address, sequence });
            saveFile(`deadmans-wallet-recovery-kit-${model.address.slice(2, 8)}-seq${sequence}.json`, serializeKit(kit), "application/json");
            if (session.status === "signed-in" && !session.mismatch) {
              await api.legacySaveMetadata(model.address, { sequence, manifestHash: prepared.manifestHash, ...(label.trim() ? { label: label.trim() } : {}) }).catch(() => undefined);
            }
            setDone(`Commitment #${sequence} recorded and the recovery kit was downloaded. Store it and the passphrase safely now.`);
            setNote(""); setFiles([]); setPass(""); setPass2(""); setAck(false);
          } catch (err) {
            setError(`The commitment was recorded, but the recovery kit could not be created: ${legacyError(err)}`);
          } finally {
            setStep(null);
          }
        },
      });
      // The review dialog is now open; leave the busy state when the user cancels it.
      setTimeout(() => setStep((s) => (s === "Waiting for you to record the commitment on-chain…" ? null : s)), 0);
    } catch (err) {
      setError(legacyError(err));
      setStep(null);
    }
  };

  return (
    <Section title="Create an encrypted bundle" description="Your passphrase never leaves this page. It is used once to protect your recovery kit.">
      <div className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="note">Message or instructions</Label><Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} placeholder="Where things are, who to call, wishes…" /></div>
        <div className="space-y-1.5"><Label htmlFor="files">Documents (up to 20 files, 10 MiB each)</Label><Input id="files" type="file" multiple disabled={busy} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></div>
        <div className="space-y-1.5"><Label htmlFor="label">Label (optional, stored by the service, not secret)</Label><Input id="label" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} disabled={busy} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="pp">Passphrase (at least {MIN_PASSPHRASE_CODEPOINTS} characters)</Label><Input id="pp" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} disabled={busy} /></div>
          <div className="space-y-1.5"><Label htmlFor="pp2">Repeat passphrase</Label><Input id="pp2" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} disabled={busy} aria-invalid={pass2 !== "" && pass !== pass2} /></div>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={busy} /><span>I understand that if I lose the recovery kit or the passphrase, nobody can recover these documents, and that anyone with both can read them.</span></label>
        <Button disabled={!passOk || !hasContent || !ack || busy} onClick={() => void start()}><FileLock2 className="h-4 w-4" /> Encrypt, upload and commit</Button>
        {step && <Notice variant="info">{step}</Notice>}
        {error && <Notice variant="destructive">{error}</Notice>}
        {done && <Notice variant="info" title="Done">{done}</Notice>}
      </div>
      {tx.dialog}
    </Section>
  );
}

function Open({ model, registry, ipfs, provider }: { model: VaultCtx["model"]; registry: string | null; ipfs: ReturnType<typeof createKuboClient>; provider: ReturnType<typeof useReadProvider> }) {
  const [kitText, setKitText] = useState<string | null>(null);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ manifest: Manifest; masterKey: Uint8Array; sequence: number; verified: boolean | null } | null>(null);
  const [preview, setPreview] = useState<Record<string, string>>({});

  const open = async () => {
    setBusy(true); setError(null); setResult(null); setPreview({});
    try {
      const kit = parseKit(kitText ?? "");
      const opened = await openBundle(kit, pass, { chainId: CHAIN_ID, vault: model.address }, ipfs);
      let verified: boolean | null = null;
      if (registry && provider) verified = await legacyAt(provider, registry).verify(model.address, BigInt(opened.contents.sequence), 1, opened.contents.manifestHash);
      setResult({ manifest: opened.manifest, masterKey: opened.masterKey, sequence: opened.contents.sequence, verified });
      setPass("");
    } catch (err) {
      setError(legacyError(err));
    } finally {
      setBusy(false);
    }
  };

  const get = async (docIndex: number, mode: "download" | "preview") => {
    if (!result) return;
    const doc = result.manifest.docs[docIndex]!;
    try {
      const bytes = await downloadDocument(result.masterKey, doc, ipfs);
      if (mode === "preview") setPreview((p) => ({ ...p, [doc.id]: new TextDecoder().decode(bytes) }));
      else saveFile(doc.name, bytes as unknown as BlobPart);
    } catch (err) {
      setError(legacyError(err));
    }
  };

  return (
    <Section title="Open a recovery kit" description="Works for anyone who has the kit file and its passphrase. Decryption happens in this browser.">
      <div className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="kit">Recovery kit file</Label><Input id="kit" type="file" accept="application/json,.json" disabled={busy} onChange={async (e) => { const f = e.target.files?.[0]; setKitText(f ? await f.text() : null); }} /></div>
        <div className="space-y-1.5"><Label htmlFor="kp">Passphrase</Label><Input id="kp" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} disabled={busy} /></div>
        <Button disabled={!kitText || pass.length === 0 || busy} onClick={() => void open()}><KeyRound className="h-4 w-4" /> {busy ? "Opening…" : "Open kit"}</Button>
        {error && <Notice variant="destructive">{error}</Notice>}
        {result && (
          <div className="space-y-3">
            {result.verified === true && <Notice variant="info" title="Commitment verified">The manifest matches commitment #{result.sequence} recorded on-chain for this vault.</Notice>}
            {result.verified === false && <Notice variant="destructive" title="Commitment does NOT match">The manifest does not match what was recorded on-chain. It may be an older or altered copy. Treat its contents with caution.</Notice>}
            {result.verified === null && <Notice variant="warning">The on-chain commitment could not be checked (no registry or provider).</Notice>}
            <ul className="space-y-3">
              {result.manifest.docs.map((d, i) => (
                <li key={d.id} className="rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{d.name}</span><span className="text-muted-foreground">{d.size} bytes · {d.mime}</span></div>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => void get(i, "download")}><Download className="h-4 w-4" /> Download</Button>
                    {d.mime === "text/plain" && <Button size="sm" variant="ghost" onClick={() => void get(i, "preview")}>Show text</Button>}
                  </div>
                  {preview[d.id] !== undefined && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">{preview[d.id]}</pre>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}

export const _unused = STAGE;
