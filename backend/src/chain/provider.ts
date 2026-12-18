import { JsonRpcProvider } from "ethers";

/** Read-only RPC provider pinned to the configured chain id (no network auto-detection). */
export function createProvider(rpcUrl: string, chainId: number): JsonRpcProvider {
  return new JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true });
}

/** Fails fast if the RPC endpoint is serving a different chain than the one configured. */
export async function assertChain(provider: JsonRpcProvider, expected: number): Promise<void> {
  const net = await provider.send("eth_chainId", []);
  const actual = Number(BigInt(net as string));
  if (actual !== expected) throw new Error(`RPC chain id ${actual} does not match CHAIN_ID ${expected}`);
}
