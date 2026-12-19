import { getAddress, isAddress } from "ethers";

/**
 * Runtime configuration from Vite environment variables + optional header network toggle.
 * Nothing here is a secret: everything is shipped to the browser.
 * Never put a private key, an API secret or a pinning-service token in any VITE_ variable.
 */
const env = import.meta.env;

export type SupportedChainId = 11155111 | 31337;
const NETWORK_STORAGE_KEY = "dmw:network";

const NETWORK_PRESETS: Record<
  SupportedChainId,
  {
    rpcUrl: string;
    explorerUrl: string;
    productionFactory: string;
    productionRegistry: string;
    demoFactory: string;
    demoRegistry: string;
  }
> = {
  11155111: {
    rpcUrl: (env.VITE_SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com").trim(),
    explorerUrl: "https://sepolia.etherscan.io",
    productionFactory: "0x761a58D938C7a2aB5da62e4D5d26D76bc828c534",
    productionRegistry: "0x94514240D5256e29EB82eAf1EcF5990F2609b7A2",
    demoFactory: "0x96F46Fe0dEE330c41a5d22f4831247167D5438F9",
    demoRegistry: "0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733",
  },
  31337: {
    rpcUrl: "http://127.0.0.1:8545",
    explorerUrl: "https://sepolia.etherscan.io",
    productionFactory: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    productionRegistry: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
    demoFactory: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    demoRegistry: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
  },
};

function readInitialChainId(): number {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(NETWORK_STORAGE_KEY);
    if (saved === "11155111" || saved === "31337") return Number(saved);
  }
  return Number(env.VITE_CHAIN_ID ?? 11155111);
}

export const CHAIN_ID = readInitialChainId();
const envChainId = Number(env.VITE_CHAIN_ID ?? 11155111);
const preset = CHAIN_ID === 11155111 || CHAIN_ID === 31337 ? NETWORK_PRESETS[CHAIN_ID] : undefined;
const useEnvOverrides = CHAIN_ID === envChainId;

export const RPC_URL = ((useEnvOverrides ? env.VITE_RPC_URL : undefined) ?? preset?.rpcUrl ?? "").trim();
const defaultApiUrl = env.PROD ? "" : "http://localhost:3001";
export const API_URL = (env.VITE_API_URL ?? defaultApiUrl).trim().replace(/\/$/, "");
export const EXPLORER_URL = ((useEnvOverrides ? env.VITE_EXPLORER_URL : undefined) ?? preset?.explorerUrl ?? "https://sepolia.etherscan.io").replace(/\/$/, "");
export const IPFS_API_URL = (env.VITE_IPFS_API_URL ?? "").trim();
export const IPFS_GATEWAY_URL = (env.VITE_IPFS_GATEWAY_URL ?? "").trim();

export const NETWORK_NAMES: Record<number, string> = { 1: "Ethereum Mainnet", 11155111: "Sepolia", 31337: "Local (Hardhat)" };
export const NETWORK_NAME = NETWORK_NAMES[CHAIN_ID] ?? `Chain ${CHAIN_ID}`;

export function setActiveNetwork(target: SupportedChainId): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NETWORK_STORAGE_KEY, String(target));
  window.location.reload();
}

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

const production = addr((useEnvOverrides ? env.VITE_PRODUCTION_FACTORY : undefined) ?? preset?.productionFactory);
const demo = addr((useEnvOverrides ? env.VITE_DEMO_FACTORY : undefined) ?? preset?.demoFactory);

/** Only factories configured here are recognised. A vault from any other factory is treated as unverified. */
export const FACTORIES: FactoryInfo[] = [
  ...(production ? [{ profile: "PRODUCTION" as const, address: production, registry: addr((useEnvOverrides ? env.VITE_PRODUCTION_REGISTRY : undefined) ?? preset?.productionRegistry), label: "Production" }] : []),
  ...(demo ? [{ profile: "DEMO" as const, address: demo, registry: addr((useEnvOverrides ? env.VITE_DEMO_REGISTRY : undefined) ?? preset?.demoRegistry), label: "Test (minutes/seconds)" }] : []),
];

export const CONFIG_PROBLEMS: string[] = [
  ...(RPC_URL ? [] : ["VITE_RPC_URL is not set: the app can only read the chain through your wallet."]),
  ...(FACTORIES.length ? [] : ["No vault factory is configured (VITE_PRODUCTION_FACTORY / VITE_DEMO_FACTORY)."]),
];

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (address: string) => `${EXPLORER_URL}/address/${address}`;
