import { Link, NavLink, Outlet } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { Notice } from "@/components/common/parts";
import { Button } from "@/components/ui/button";
import { ConnectButton } from "./ConnectButton";
import { CONFIG_PROBLEMS, NETWORK_NAME } from "@/contracts/config";
import { cn } from "@/lib/cn";
import { useWallet } from "@/wallet/WalletContext";

const topNav = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/create", label: "Create vault" },
  { to: "/claim", label: "Claim assets" },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn("rounded-md px-3 py-1.5 text-sm transition-colors", isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground");

export function AppShell() {
  const wallet = useWallet();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary" /> DeadMan's Wallet</Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {topNav.map((n) => <NavLink key={n.to} to={n.to} className={linkClass}>{n.label}</NavLink>)}
          </nav>
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-border bg-secondary/50 px-2.5 py-1 text-xs font-medium text-primary">
              Sepolia Testnet
            </span>
            <ConnectButton />
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 md:hidden" aria-label="Main (mobile)">
          {topNav.map((n) => <NavLink key={n.to} to={n.to} className={linkClass}>{n.label}</NavLink>)}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <div className="mb-6 space-y-3 empty:hidden">
          {CONFIG_PROBLEMS.length > 0 && (
            <Notice variant="warning" title="Configuration incomplete"><ul className="ml-4 list-disc">{CONFIG_PROBLEMS.map((p) => <li key={p}>{p}</li>)}</ul></Notice>
          )}
          {wallet.wrongNetwork && (
            <Notice variant="destructive" title="Wrong network">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Your wallet is on a different network. Switch to {NETWORK_NAME} to read or change anything here.</span>
                <Button size="sm" variant="outline" onClick={() => void wallet.switchNetwork()}>
                  Switch to Sepolia
                </Button>
              </div>
            </Notice>
          )}
        </div>
        <Outlet />
      </main>

      <footer className="border-t border-border py-6 text-xs text-muted-foreground">
        <div className="mx-auto max-w-6xl px-4">
          DeadMan's Wallet — Ethereum Sepolia Digital Inheritance Protocol (`DeadMansWallet.sol`).
        </div>
      </footer>
    </div>
  );
}
