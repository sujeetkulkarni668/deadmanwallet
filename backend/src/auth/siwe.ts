import { SiweMessage } from "siwe";
import type { Provider } from "ethers";

export interface SiweRules {
  /** Required `domain` of every message (host[:port]). */
  domain: string;
  chainId: number;
  /** Required origin of the message `uri`. */
  origin: string;
  /** Longest allowed distance between issuance and expiry, and between now and expiry. */
  maxLifetimeMs: number;
  clockSkewMs: number;
}

export interface SiweFields {
  domain: string;
  chainId: number;
  uri: string;
  nonce: string;
  issuedAt?: string | undefined;
  expirationTime?: string | undefined;
  notBefore?: string | undefined;
}

export class SiweRejected extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = "SiweRejected";
  }
}

/**
 * Pure policy checks on the parsed message. The signature itself is verified separately. Every check must hold:
 * domain, chain, URI origin, expiry present and bounded, issuance recent, not-before reached.
 */
export function checkSiweFields(m: SiweFields, rules: SiweRules, nowMs: number): void {
  if (m.domain !== rules.domain) throw new SiweRejected("domain mismatch");
  if (m.chainId !== rules.chainId) throw new SiweRejected("chain mismatch");

  let uriOrigin: string;
  try {
    uriOrigin = new URL(m.uri).origin;
  } catch {
    throw new SiweRejected("invalid uri");
  }
  if (uriOrigin !== rules.origin) throw new SiweRejected("uri origin mismatch");

  if (!m.expirationTime) throw new SiweRejected("expirationTime is required");
  const expires = Date.parse(m.expirationTime);
  if (Number.isNaN(expires)) throw new SiweRejected("invalid expirationTime");
  if (expires <= nowMs) throw new SiweRejected("message expired");
  if (expires - nowMs > rules.maxLifetimeMs + rules.clockSkewMs) throw new SiweRejected("expirationTime too far in the future");

  if (!m.issuedAt) throw new SiweRejected("issuedAt is required");
  const issued = Date.parse(m.issuedAt);
  if (Number.isNaN(issued)) throw new SiweRejected("invalid issuedAt");
  if (issued - nowMs > rules.clockSkewMs) throw new SiweRejected("issuedAt is in the future");
  if (nowMs - issued > rules.maxLifetimeMs + rules.clockSkewMs) throw new SiweRejected("message is too old");

  if (m.notBefore) {
    const nb = Date.parse(m.notBefore);
    if (Number.isNaN(nb)) throw new SiweRejected("invalid notBefore");
    if (nb - nowMs > rules.clockSkewMs) throw new SiweRejected("message not yet valid");
  }
}

/**
 * Parses the message, applies the policy, then verifies the signature (EOA, or ERC-1271 through the provider).
 * Returns the signer address in lowercase. The nonce must be consumed by the caller, atomically, afterwards.
 */
export async function verifySiweMessage(
  rawMessage: string,
  signature: string,
  rules: SiweRules,
  provider: Provider,
  nowMs = Date.now(),
): Promise<{ address: string; nonce: string }> {
  let message: SiweMessage;
  try {
    message = new SiweMessage(rawMessage);
  } catch {
    throw new SiweRejected("malformed message");
  }

  checkSiweFields(
    {
      domain: message.domain,
      chainId: message.chainId,
      uri: message.uri,
      nonce: message.nonce,
      issuedAt: message.issuedAt,
      expirationTime: message.expirationTime,
      notBefore: message.notBefore,
    },
    rules,
    nowMs,
  );

  const result = await message.verify(
    { signature, domain: rules.domain, nonce: message.nonce, time: new Date(nowMs).toISOString() },
    { provider, suppressExceptions: true },
  );
  if (!result.success) throw new SiweRejected("invalid signature");

  return { address: message.address.toLowerCase(), nonce: message.nonce };
}
