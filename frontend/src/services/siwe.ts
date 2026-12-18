import { SiweMessage } from "siwe";
import { getAddress, type Signer } from "ethers";
import { api, setCsrfToken } from "./api";

/**
 * Sign-In with Ethereum. The wallet signs a plain-text message; the app never sees a private key or seed phrase and
 * the signature grants no access to funds.
 */
export async function signInWithEthereum(signer: Signer, address: string, chainId: number) {
  const { nonce } = await api.nonce();
  const now = Date.now();
  const message = new SiweMessage({
    domain: window.location.host,
    address: getAddress(address),
    statement: "Sign in to DeadMan's Wallet. This does not give the app access to your funds.",
    uri: window.location.origin,
    version: "1",
    chainId,
    nonce,
    issuedAt: new Date(now).toISOString(),
    expirationTime: new Date(now + 10 * 60 * 1000).toISOString(),
  }).prepareMessage();

  const signature = await signer.signMessage(message);
  const session = await api.verify(message, signature);
  setCsrfToken(session.csrfToken);
  return session;
}
