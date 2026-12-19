import { BrowserProvider, toBeHex, type JsonRpcSigner } from "ethers";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CHAIN_ID, EXPLORER_URL, NETWORK_NAME, RPC_URL } from "@/contracts/config";
import { describeError, isUserRejection } from "@/utils/errors";

export type WalletStatus = "no-wallet" | "disconnected" | "connecting" | "connected";

interface WalletValue {
  status: WalletStatus;
  address: string | null;
  chainId: number | null;
  wrongNetwork: boolean;
  error: string | null;
  browserProvider: BrowserProvider | null;
  connect(): Promise<void>;
  disconnect(): void;
  switchNetwork(): Promise<void>;
  /** Switches to the configured network if needed and throws if that does not succeed. */
  ensureNetwork(): Promise<void>;
  getSigner(): Promise<JsonRpcSigner>;
}

const Ctx = createContext<WalletValue | null>(null);
const FLAG = "dmw:wallet-disconnected"; // UI preference only; no keys or secrets are ever stored

/**
 * MetaMask (or any EIP-1193 wallet) connection. This app never asks for, receives or stores a private key or seed
 * phrase: every transaction and signature is approved inside the user's own wallet.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
  const eth = typeof window === "undefined" ? undefined : window.ethereum;
  const browserProvider = useMemo(() => (eth ? new BrowserProvider(eth, "any") : null), [eth]);
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Restore an existing permission silently (no prompt), unless the user disconnected in this browser session.
  useEffect(() => {
    if (!eth) return;
    let cancelled = false;
    (async () => {
      try {
        const [accounts, hex] = (await Promise.all([eth.request({ method: "eth_accounts" }), eth.request({ method: "eth_chainId" })])) as [string[], string];
        if (cancelled) return;
        setChainId(parseInt(hex, 16));
        if (accounts[0] && sessionStorage.getItem(FLAG) !== "1") setAddress(accounts[0]);
      } catch {
        /* wallet not ready; the user can connect manually */
      }
    })();
    return () => { cancelled = true; };
  }, [eth]);

  useEffect(() => {
    if (!eth?.on) return;
    const onAccounts = (accounts: unknown) => {
      const first = Array.isArray(accounts) ? (accounts[0] as string | undefined) : undefined;
      setAddress(first && sessionStorage.getItem(FLAG) !== "1" ? first : null);
    };
    const onChain = (hex: unknown) => setChainId(parseInt(String(hex), 16));
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [eth]);

  const connect = useCallback(async () => {
    if (!eth) return;
    setError(null);
    setConnecting(true);
    try {
      sessionStorage.removeItem(FLAG);
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const hex = (await eth.request({ method: "eth_chainId" })) as string;
      setChainId(parseInt(hex, 16));
      setAddress(accounts[0] ?? null);
    } catch (err) {
      setError(isUserRejection(err) ? "Connection cancelled in your wallet." : describeError(err));
    } finally {
      setConnecting(false);
    }
  }, [eth]);

  const disconnect = useCallback(() => {
    sessionStorage.setItem(FLAG, "1");
    setAddress(null);
    // Best effort: ask the wallet to forget this site. Not every wallet supports it.
    void eth?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => undefined);
  }, [eth]);

  const switchNetwork = useCallback(async () => {
    if (!eth) return;
    setError(null);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toBeHex(CHAIN_ID) }] });
    } catch (err) {
      const code = (err as { code?: number }).code;
      if (code === 4902 && (CHAIN_ID === 11155111 || CHAIN_ID === 31337)) {
        try {
          await eth.request({
            method: "wallet_addEthereumChain",
            params: [
              CHAIN_ID === 11155111
                ? {
                    chainId: toBeHex(CHAIN_ID),
                    chainName: "Ethereum Sepolia",
                    nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
                    rpcUrls: [RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com"],
                    blockExplorerUrls: [EXPLORER_URL],
                  }
                : {
                    chainId: toBeHex(CHAIN_ID),
                    chainName: "Local (Hardhat)",
                    nativeCurrency: { name: "Hardhat ETH", symbol: "ETH", decimals: 18 },
                    rpcUrls: [RPC_URL || "http://127.0.0.1:8545"],
                  },
            ],
          });
          return;
        } catch (addErr) {
          setError(isUserRejection(addErr) ? "Network addition cancelled." : describeError(addErr));
          throw addErr;
        }
      }
      setError(code === 4902 ? `Add the ${NETWORK_NAME} network to your wallet first, then try again.` : isUserRejection(err) ? "Network switch cancelled." : describeError(err));
      throw err;
    }
  }, [eth]);

  const ensureNetwork = useCallback(async () => {
    if (!eth) throw new Error("No wallet found.");
    const current = parseInt((await eth.request({ method: "eth_chainId" })) as string, 16);
    if (current === CHAIN_ID) return;
    await switchNetwork();
    const after = parseInt((await eth.request({ method: "eth_chainId" })) as string, 16);
    if (after !== CHAIN_ID) throw new Error(`Please switch your wallet to ${NETWORK_NAME} and try again.`);
  }, [eth, switchNetwork]);

  const getSigner = useCallback(async () => {
    if (!browserProvider || !address) throw new Error("Connect your wallet first.");
    return browserProvider.getSigner(address);
  }, [browserProvider, address]);

  const status: WalletStatus = !eth ? "no-wallet" : connecting ? "connecting" : address ? "connected" : "disconnected";
  const value: WalletValue = {
    status, address, chainId, error, browserProvider,
    wrongNetwork: status === "connected" && chainId !== null && chainId !== CHAIN_ID,
    connect, disconnect, switchNetwork, ensureNetwork, getSigner,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used inside WalletProvider");
  return v;
}
