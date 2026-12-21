import { Button } from "@/components/ui/button";
import { Notice, PageHeader, Row, Section, useWalletEthBalance } from "@/components/common/parts";
import { CHAIN_ID, CONTRACT_ADDRESS, NETWORK_NAME } from "@/contracts/config";
import { useWallet } from "@/wallet/WalletContext";

export default function Connect() {
  const w = useWallet();
  const balance = useWalletEthBalance();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Connect wallet" description="Your MetaMask wallet signs every transaction directly. No private keys or seed phrases are ever stored." />

      {w.status === "no-wallet" && <Notice variant="warning" title="No wallet found">Install MetaMask (or another browser wallet), then reload this page.</Notice>}
      {w.error && <Notice variant="destructive">{w.error}</Notice>}

      <Section title="Wallet">
        <Row label="Status">{w.status === "connected" ? "Connected" : w.status === "connecting" ? "Connecting…" : w.status === "no-wallet" ? "No wallet" : "Disconnected"}</Row>
        <Row label="Account">{w.address ?? "—"}</Row>
        <Row label="Sepolia ETH balance">{balance ?? "—"}</Row>
        <Row label="Wallet network">{w.chainId === null ? "—" : `Chain ${w.chainId}`}{w.wrongNetwork && <span className="ml-2 text-destructive">(wrong network)</span>}</Row>
        <Row label="Required network">{NETWORK_NAME} (chain {CHAIN_ID})</Row>
        <Row label="Contract">{CONTRACT_ADDRESS || "Not configured"}</Row>
        <div className="mt-4 flex flex-wrap gap-2">
          {w.status !== "connected" && w.status !== "no-wallet" && <Button onClick={() => void w.connect()} disabled={w.status === "connecting"}>Connect MetaMask</Button>}
          {w.wrongNetwork && <Button variant="destructive" onClick={() => void w.switchNetwork().catch(() => undefined)}>Switch to {NETWORK_NAME}</Button>}
          {w.status === "connected" && <Button variant="outline" onClick={w.disconnect}>Disconnect</Button>}
        </div>
      </Section>
    </div>
  );
}
