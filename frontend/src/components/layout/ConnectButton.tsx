import { Link } from "react-router-dom";
import { AlertTriangle, Loader2, LogOut, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWalletEthBalance } from "@/components/common/parts";
import { NETWORK_NAME } from "@/contracts/config";
import { shortAddress } from "@/utils/format";
import { useWallet } from "@/wallet/WalletContext";

export function ConnectButton() {
  const w = useWallet();
  const balance = useWalletEthBalance();

  if (w.status === "no-wallet") {
    return <Button asChild variant="outline" size="sm"><a href="https://metamask.io/download/" target="_blank" rel="noreferrer noopener">Install MetaMask</a></Button>;
  }
  if (w.status === "connecting") return <Button size="sm" disabled><Loader2 className="h-4 w-4 animate-spin" /> Connecting…</Button>;
  if (w.status === "disconnected") return <Button size="sm" onClick={() => void w.connect()}><Wallet className="h-4 w-4" /> Connect wallet</Button>;
  return (
    <div className="flex items-center gap-2">
      {w.wrongNetwork && (
        <Button size="sm" variant="destructive" onClick={() => void w.switchNetwork().catch(() => undefined)}>
          <AlertTriangle className="h-4 w-4" /> Switch to {NETWORK_NAME}
        </Button>
      )}
      {balance && (
        <span className="hidden rounded-md border border-border bg-secondary/40 px-2.5 py-1 font-mono text-xs text-muted-foreground sm:inline">
          {balance}
        </span>
      )}
      <Button asChild size="sm" variant="outline"><Link to="/connect" title={w.address ?? ""}><Wallet className="h-4 w-4" /> {shortAddress(w.address ?? "")}</Link></Button>
      <Button size="icon" variant="ghost" aria-label="Disconnect wallet" title="Disconnect" onClick={w.disconnect}><LogOut className="h-4 w-4" /></Button>
    </div>
  );
}
