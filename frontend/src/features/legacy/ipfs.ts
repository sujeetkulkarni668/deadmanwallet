/**
 * Ciphertext-only IPFS access. Content is already encrypted and authenticated before it reaches this module, so
 * IPFS (public by nature) only ever sees ciphertext. No credentials are handled here: point `apiUrl` at your own
 * IPFS node or at a pinning proxy you control. Never put a pinning-service secret in frontend configuration.
 */
export interface IpfsClient {
  add(bytes: Uint8Array): Promise<string>;
  cat(cid: string): Promise<Uint8Array>;
}

export const MAX_CIPHERTEXT_BYTES = 12 * 1024 * 1024;
const CID_PATTERN = /^[A-Za-z0-9]{46,100}$/;

export function isPlausibleCid(cid: string): boolean {
  return CID_PATTERN.test(cid);
}

function csrfFromCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = /(?:^|;\s*)dmw_csrf=([^;]+)/.exec(document.cookie);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Client for a Kubo-compatible HTTP API (add) and an HTTP gateway (read). */
export function createKuboClient(apiUrl: string, gatewayUrl: string): IpfsClient {
  const api = apiUrl.replace(/\/$/, "");
  const gateway = gatewayUrl.replace(/\/$/, "");
  const isBackendProxy = api.startsWith("/") || api.includes("/ipfs");
  return {
    async add(bytes) {
      if (bytes.length > MAX_CIPHERTEXT_BYTES) throw new Error("File is too large for the Digital Legacy feature.");
      const form = new FormData();
      form.append("file", new Blob([bytes as unknown as BlobPart]), "ciphertext.bin");
      const headers: Record<string, string> = {};
      if (isBackendProxy) {
        const csrf = csrfFromCookie();
        if (csrf) headers["x-csrf-token"] = csrf;
      }
      const res = await fetch(`${api}/api/v0/add?cid-version=1&pin=true`, {
        method: "POST",
        body: form,
        headers,
        ...(isBackendProxy ? { credentials: "include" as const } : {}),
      });
      if (!res.ok) throw new Error(`IPFS upload failed (${res.status}).`);
      const json = (await res.json()) as { Hash?: string };
      if (!json.Hash || !isPlausibleCid(json.Hash)) throw new Error("IPFS returned an unexpected response.");
      return json.Hash;
    },
    async cat(cid) {
      if (!isPlausibleCid(cid)) throw new Error("Invalid content identifier.");
      const res = await fetch(`${gateway}/ipfs/${cid}`);
      if (!res.ok) throw new Error(`IPFS download failed (${res.status}).`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > MAX_CIPHERTEXT_BYTES + 1024) throw new Error("Downloaded data is larger than allowed.");
      return buf;
    },
  };
}
