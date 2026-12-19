import { Link, NavLink, Outlet, useMatch } from "react-router-dom";
import { toBeHex } from "ethers";
import { ShieldCheck } from "lucide-react";
import { Notice } from "@/components/common/parts";
import { ConnectButton } from "./ConnectButton";
import { CHAIN_ID, CONFIG_PROBLEMS, NETWORK_NAME, setActiveNetwork, type SupportedChainId } from "@/contracts/config";
import { cn } from "@/lib/cn";
import { useWallet } from "@/wallet/WalletContext";

const topNav = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/create", label: "Create vault" },
  { to: "/settings", label: "Settings" },
];

const vaultNav = [
  { path: "", label: "Overview" },
  { path: "/beneficiaries", label: "Beneficiaries" },
  { path: "/guardians", label: "Guardians" },
  { path: "/assets", label: "Assets" },
  { path: "/legacy", label: "Digital Legacy" },
  { path: "/security", label: "Security" },
  { path: "/history", label: "History" },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn("rounded-md px-3 py-1.5 text-sm transition-colors", isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground");

function NetworkToggle() {
  const switchTo = async (target: SupportedChainId) => {
    if (target === CHAIN_ID) return;
    const eth = typeof window === "undefined" ? undefined : window.ethereum;
    if (eth) {
      try {
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toBeHex(target) }] });
      } catch (err) {
        if ((err as { code?: number }).code === 4902) {
          await eth.request({
            method: "wallet_addEthereumChain",
            params: [
              target === 11155111
                ? {
                    chainId: toBeHex(11155111),
                    chainName: "Ethereum Sepolia",
                    nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
                    rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
                    blockExplorerUrls: ["https://sepolia.etherscan.io"],
                  }
                : {
                    chainId: toBeHex(31337),
                    chainName: "Local (Hardhat)",
                    nativeCurrency: { name: "Hardhat ETH", symbol: "ETH", decimals: 18 },
                    rpcUrls: ["http://127.0.0.1:8545"],
                  },
            ],
          }).catch(() => undefined);
        }
      }
    }
    setActiveNetwork(target);
  };

  return (
    <div className="inline-flex items-center rounded-md border border-border bg-secondary/40 p-0.5 text-xs" role="group" aria-label="Network">
      {([
        [31337, "Hardhat"],
        [11155111, "Sepolia"],
      ] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => void switchTo(id)}
          className={cn(
            "rounded px-2.5 py-1 font-medium transition-colors",
            CHAIN_ID === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function AppShell() {
  const wallet = useWallet();
  const vaultMatch = useMatch("/vault/:address/*");
  const vaultAddress = vaultMatch?.params.address;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary" /> DeadMan's Wallet</Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {topNav.map((n) => <NavLink key={n.to} to={n.to} className={linkClass}>{n.label}</NavLink>)}
          </nav>
          <div className="flex items-center gap-2">
            <NetworkToggle />
            <ConnectButton />
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 md:hidden" aria-label="Main (mobile)">
          {topNav.map((n) => <NavLink key={n.to} to={n.to} className={linkClass}>{n.label}</NavLink>)}
        </nav>
        {vaultAddress && (
          <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Vault">
            {vaultNav.map((n) => <NavLink key={n.path} end={n.path === ""} to={`/vault/${vaultAddress}${n.path}`} className={linkClass}>{n.label}</NavLink>)}
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <div className="mb-6 space-y-3 empty:hidden">
          {CONFIG_PROBLEMS.length > 0 && (
            <Notice variant="warning" title="Configuration incomplete"><ul className="ml-4 list-disc">{CONFIG_PROBLEMS.map((p) => <li key={p}>{p}</li>)}</ul></Notice>
          )}
          {wallet.wrongNetwork && (
            <Notice variant="destructive" title="Wrong network">Your wallet is on a different network. Switch to {NETWORK_NAME} to read or change anything here.</Notice>
          )}
        </div>
        <Outlet />
      </main>

      <footer className="border-t border-border py-6 text-xs text-muted-foreground">
        <div className="mx-auto max-w-6xl space-y-2 px-4">
          <p>DeadMan's Wallet is programmable digital succession. Inactivity is not proof of death, incapacity or consent, and this is not a legally valid will.</p>
          <p>Unaudited software. Testnet use only until an independent security audit has been completed. Never share your seed phrase or private key with anyone.</p>
        </div>
      </footer>
    </div>
  );
}
