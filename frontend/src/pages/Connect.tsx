import { Button } from "@/components/ui/button";
import { Notice, PageHeader, Row, Section } from "@/components/common/parts";
import { CHAIN_ID, NETWORK_NAME } from "@/contracts/config";
import { useSession } from "@/hooks/useSession";
import { shortAddress } from "@/utils/format";
import { useWallet } from "@/wallet/WalletContext";

export default function Connect() {
  const w = useWallet();
  const s = useSession();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Connect wallet" description="Your wallet signs every transaction. This app never asks for, sees or stores your seed phrase or private key." />

      {w.status === "no-wallet" && <Notice variant="warning" title="No wallet found">Install MetaMask (or another browser wallet), then reload this page.</Notice>}
      {w.error && <Notice variant="destructive">{w.error}</Notice>}

      <Section title="Wallet">
        <Row label="Status">{w.status === "connected" ? "Connected" : w.status === "connecting" ? "Connecting…" : w.status === "no-wallet" ? "No wallet" : "Disconnected"}</Row>
        <Row label="Account">{w.address ?? "—"}</Row>
        <Row label="Wallet network">{w.chainId === null ? "—" : `Chain ${w.chainId}`}{w.wrongNetwork && <span className="ml-2 text-destructive">(wrong network)</span>}</Row>
        <Row label="Required network">{NETWORK_NAME} (chain {CHAIN_ID})</Row>
        <div className="mt-4 flex flex-wrap gap-2">
          {w.status !== "connected" && w.status !== "no-wallet" && <Button onClick={() => void w.connect()} disabled={w.status === "connecting"}>Connect MetaMask</Button>}
          {w.wrongNetwork && <Button variant="destructive" onClick={() => void w.switchNetwork().catch(() => undefined)}>Switch to {NETWORK_NAME}</Button>}
          {w.status === "connected" && <Button variant="outline" onClick={w.disconnect}>Disconnect</Button>}
        </div>
      </Section>

      <Section title="Sign in (optional)" description="Signing in lets the service send you reminders and show indexed history. It never gives anyone access to your funds. The chain stays the source of truth either way.">
        {!s.backendAvailable && <Notice variant="warning">The service is not reachable. Everything on the chain still works without it.</Notice>}
        {s.status === "signed-in" ? (
          <div className="space-y-3">
            <Row label="Signed in as">{shortAddress(s.address ?? "")}</Row>
            {s.mismatch && <Notice variant="warning">The signed-in account differs from the connected wallet. Sign out and sign in again with the wallet you want to use.</Notice>}
            <Button variant="outline" onClick={() => void s.signOut()}>Sign out</Button>
          </div>
        ) : (
          <Button onClick={() => void s.signIn()} disabled={w.status !== "connected" || w.wrongNetwork || !s.backendAvailable}>Sign in with Ethereum</Button>
        )}
        {s.error && <div className="mt-3"><Notice variant="destructive">{s.error}</Notice></div>}
      </Section>
    </div>
  );
}
