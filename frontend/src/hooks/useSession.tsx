import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, setCsrfToken, ApiError } from "@/services/api";
import { signInWithEthereum } from "@/services/siwe";
import { CHAIN_ID } from "@/contracts/config";
import { describeError, isUserRejection } from "@/utils/errors";
import { useWallet } from "@/wallet/WalletContext";

interface SessionValue {
  status: "loading" | "signed-out" | "signed-in";
  address: string | null;
  /** False when the backend could not be reached. The app still works from the chain. */
  backendAvailable: boolean;
  /** The signed-in session belongs to a different wallet than the one currently connected. */
  mismatch: boolean;
  error: string | null;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const [status, setStatus] = useState<SessionValue["status"]>("loading");
  const [address, setAddress] = useState<string | null>(null);
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.me()
      .then((me) => { if (!cancelled) { setCsrfToken(me.csrfToken); setAddress(me.address); setStatus("signed-in"); } })
      .catch((err) => {
        if (cancelled) return;
        setBackendAvailable(!(err instanceof ApiError && err.code === "network"));
        setStatus("signed-out");
      });
    return () => { cancelled = true; };
  }, []);

  const signIn = useCallback(async () => {
    setError(null);
    try {
      if (!wallet.address) throw new Error("Connect your wallet first.");
      await wallet.ensureNetwork();
      const signer = await wallet.getSigner();
      const session = await signInWithEthereum(signer, wallet.address, CHAIN_ID);
      setAddress(session.address);
      setStatus("signed-in");
      setBackendAvailable(true);
    } catch (err) {
      if (!isUserRejection(err)) setError(err instanceof ApiError ? err.message : describeError(err));
    }
  }, [wallet]);

  const signOut = useCallback(async () => {
    try { await api.logout(); } catch { /* the cookie is cleared server-side when reachable; otherwise it expires */ }
    setCsrfToken(null);
    setAddress(null);
    setStatus("signed-out");
  }, []);

  const mismatch = status === "signed-in" && !!address && !!wallet.address && address.toLowerCase() !== wallet.address.toLowerCase();
  return <Ctx.Provider value={{ status, address, backendAvailable, mismatch, error, signIn, signOut }}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession must be used inside SessionProvider");
  return v;
}
