import { getAddress, isAddress } from "ethers";

/**
 * Runtime configuration from Vite environment variables. Nothing here is a secret: everything is shipped to the
 * browser. Never put a private key, an API secret or a pinning-service token in any VITE_ variable.
 */
const env = import.meta.env;

export const CHAIN_ID = Number(env.VITE_CHAIN_ID ?? 11155111);
export const RPC_URL = (env.VITE_RPC_URL ?? "").trim();
const defaultApiUrl = env.PROD ? "" : "http://localhost:3001";
export const API_URL = (env.VITE_API_URL ?? defaultApiUrl).trim().replace(/\/$/, "");
export const EXPLORER_URL = (env.VITE_EXPLORER_URL ?? "https://sepolia.etherscan.io").replace(/\/$/, "");
export const IPFS_API_URL = (env.VITE_IPFS_API_URL ?? "").trim();
export const IPFS_GATEWAY_URL = (env.VITE_IPFS_GATEWAY_URL ?? "").trim();

export const NETWORK_NAMES: Record<number, string> = { 1: "Ethereum Mainnet", 11155111: "Sepolia", 31337: "Local (Hardhat)" };
export const NETWORK_NAME = NETWORK_NAMES[CHAIN_ID] ?? `Chain ${CHAIN_ID}`;

export type ProfileKey = "PRODUCTION" | "DEMO";

export interface FactoryInfo {
  profile: ProfileKey;
  address: string;
  registry: string | null;
  label: string;
}

function addr(value: string | undefined): string | null {
  return value && isAddress(value.trim()) ? getAddress(value.trim()) : null;
}

const production = addr(env.VITE_PRODUCTION_FACTORY);
const demo = addr(env.VITE_DEMO_FACTORY);

/** Only factories configured here are recognised. A vault from any other factory is treated as unverified. */
export const FACTORIES: FactoryInfo[] = [
  ...(production ? [{ profile: "PRODUCTION" as const, address: production, registry: addr(env.VITE_PRODUCTION_REGISTRY), label: "Production profile" }] : []),
  ...(demo ? [{ profile: "DEMO" as const, address: demo, registry: addr(env.VITE_DEMO_REGISTRY), label: "Demo profile (test timings)" }] : []),
];

export const CONFIG_PROBLEMS: string[] = [
  ...(RPC_URL ? [] : ["VITE_RPC_URL is not set: the app can only read the chain through your wallet."]),
  ...(FACTORIES.length ? [] : ["No vault factory is configured (VITE_PRODUCTION_FACTORY / VITE_DEMO_FACTORY)."]),
];

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (address: string) => `${EXPLORER_URL}/address/${address}`;
