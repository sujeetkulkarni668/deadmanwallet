import { getAddress, isAddress } from "ethers";

const env = import.meta.env;

export const CHAIN_ID = 11155111;
export const NETWORK_NAME = "Sepolia";
export const RPC_URL = (env.VITE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com").trim();
export const EXPLORER_URL = (env.VITE_EXPLORER_URL ?? "https://sepolia.etherscan.io").replace(/\/$/, "");

const rawContract = (env.VITE_CONTRACT_ADDRESS ?? "0x6BF8455e4fAb5387b98959A8ab7d5B304Ecd60A4").trim();
export const CONTRACT_ADDRESS = isAddress(rawContract) ? getAddress(rawContract) : "";
export const DEPLOY_BLOCK = Number(env.VITE_DEPLOY_BLOCK ?? 12385251);

export const CONFIG_PROBLEMS: string[] = [
  ...(RPC_URL ? [] : ["VITE_RPC_URL is not set."]),
  ...(CONTRACT_ADDRESS ? [] : ["DeadMansWallet contract address is not configured."]),
];

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (address: string) => `${EXPLORER_URL}/address/${address}`;
