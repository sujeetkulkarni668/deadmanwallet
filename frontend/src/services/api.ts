import { API_URL } from "@/contracts/config";

/**
 * Backend client. The backend only handles sign-in, notification preferences, indexed history and non-secret
 * metadata. It is never the source of truth for balances, ownership or lifecycle: those are read from the chain.
 */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

let csrf: string | null = null;
export const setCsrfToken = (t: string | null) => { csrf = t; };

function csrfFromCookie(): string | null {
  const m = /(?:^|;\s*)dmw_csrf=([^;]+)/.exec(typeof document === "undefined" ? "" : document.cookie);
  return m ? decodeURIComponent(m[1]!) : null;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_URL) {
    throw new ApiError(0, "unconfigured", "Backend service URL is not configured.");
  }
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET") {
    const token = csrf ?? csrfFromCookie();
    if (token) headers["x-csrf-token"] = token;
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, credentials: "include", body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "network", "Could not reach the DeadMan's Wallet service.");
  }
  const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "error", json?.error?.message ?? res.statusText);
  return json as T;
}

export interface ApiEvent {
  name: string;
  args: Record<string, unknown>;
  txHash: string;
  logIndex: number;
  blockNumber: string;
  blockHash: string;
  timestamp: string;
}

export interface Preferences {
  email: string | null;
  emailVerified: boolean;
  enableReminders: boolean;
  enableLifecycle: boolean;
  enableClaims: boolean;
}

export interface LegacyItem { sequence: number; commitment: string; manifestHash: string | null; label: string | null; createdBlock: string }

export const api = {
  nonce: () => request<{ nonce: string }>("POST", "/auth/nonce", {}),
  verify: (message: string, signature: string) => request<{ address: string; csrfToken: string; expiresAt: string }>("POST", "/auth/verify", { message, signature }),
  me: () => request<{ address: string; csrfToken: string }>("GET", "/auth/me"),
  logout: () => request<{ ok: true }>("POST", "/auth/logout", {}),
  vaultEvents: (address: string, before?: string, limit = 50) =>
    request<{ events: ApiEvent[]; nextBefore: string | null }>("GET", `/vaults/${address}/events?limit=${limit}${before ? `&before=${before}` : ""}`),
  getPreferences: () => request<Preferences>("GET", "/notifications/preferences"),
  putPreferences: (p: Pick<Preferences, "enableReminders" | "enableLifecycle" | "enableClaims">) => request("PUT", "/notifications/preferences", p),
  requestEmail: (email: string) => request<{ ok: true }>("POST", "/notifications/email", { email }),
  confirmEmail: (token: string) => request<{ ok: true }>("POST", "/notifications/email/confirm", { token }),
  deleteEmail: () => request<{ ok: true }>("DELETE", "/notifications/email"),
  getBeneficiaryLabels: (vault: string) => request<{ labels: { address: string; displayName: string }[] }>("GET", `/vaults/${vault}/beneficiary-labels`),
  putBeneficiaryLabels: (vault: string, labels: { address: string; displayName: string }[]) => request("PUT", `/vaults/${vault}/beneficiary-labels`, { labels }),
  legacyList: (vault: string) => request<{ items: LegacyItem[] }>("GET", `/legacy/${vault}`),
  legacySaveMetadata: (vault: string, body: { sequence: number; manifestHash: string; label?: string }) => request("POST", `/legacy/${vault}/metadata`, body),
};
