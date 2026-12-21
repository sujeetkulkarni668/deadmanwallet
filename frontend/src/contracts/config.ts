import { getAddress, isAddress } from "ethers";

const env = import.meta.env;

export type SupportedChainId = 11155111 | 31337;
const NETWORK_STORAGE_KEY = "dmw:network";

const NETWORK_PRESETS: Record<
  SupportedChainId,
  { rpcUrl: string; explorerUrl: string; contractAddress: string }
> = {
  11155111: {
    rpcUrl: (env.VITE_SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com").trim(),
    explorerUrl: "https://sepolia.etherscan.io",
    contractAddress: (env.VITE_SEPOLIA_CONTRACT ?? "").trim(),
  },
  31337: {
    rpcUrl: "http://127.0.0.1:8545",
    explorerUrl: "https://sepolia.etherscan.io",
    contractAddress: (env.VITE_HARDHAT_CONTRACT ?? "0x5FbDB2315678afecb367f032d93F642f64180aa3").trim(),
  },
};

function readInitialChainId(): number {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(NETWORK_STORAGE_KEY);
    if (saved === "11155111" || saved === "31337") return Number(saved);
  }
  return Number(env.VITE_CHAIN_ID ?? 31337);
}

export const CHAIN_ID = readInitialChainId();
const envChainId = Number(env.VITE_CHAIN_ID ?? 31337);
const preset = CHAIN_ID === 11155111 || CHAIN_ID === 31337 ? NETWORK_PRESETS[CHAIN_ID] : undefined;
const useEnvOverrides = CHAIN_ID === envChainId;

export const RPC_URL = ((useEnvOverrides ? env.VITE_RPC_URL : undefined) ?? preset?.rpcUrl ?? "").trim();
export const EXPLORER_URL = ((useEnvOverrides ? env.VITE_EXPLORER_URL : undefined) ?? preset?.explorerUrl ?? "https://sepolia.etherscan.io").replace(/\/$/, "");
const rawContract = (useEnvOverrides ? env.VITE_CONTRACT_ADDRESS : undefined) ?? preset?.contractAddress ?? "";
export const CONTRACT_ADDRESS = isAddress(rawContract) ? getAddress(rawContract) : "";

export const NETWORK_NAMES: Record<number, string> = { 1: "Ethereum Mainnet", 11155111: "Sepolia", 31337: "Local (Hardhat)" };
export const NETWORK_NAME = NETWORK_NAMES[CHAIN_ID] ?? `Chain ${CHAIN_ID}`;

export function setActiveNetwork(target: SupportedChainId): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NETWORK_STORAGE_KEY, String(target));
  window.location.reload();
}

export const CONFIG_PROBLEMS: string[] = [
  ...(RPC_URL ? [] : ["VITE_RPC_URL is not set."]),
  ...(CONTRACT_ADDRESS ? [] : [`DeadMansWallet contract address is not configured for ${NETWORK_NAME}.`]),
];

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (address: string) => `${EXPLORER_URL}/address/${address}`;
