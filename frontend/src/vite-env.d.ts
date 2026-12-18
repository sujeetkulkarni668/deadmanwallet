/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_RPC_URL?: string;
  readonly VITE_EXPLORER_URL?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_PRODUCTION_FACTORY?: string;
  readonly VITE_DEMO_FACTORY?: string;
  readonly VITE_PRODUCTION_REGISTRY?: string;
  readonly VITE_DEMO_REGISTRY?: string;
  readonly VITE_IPFS_API_URL?: string;
  readonly VITE_IPFS_GATEWAY_URL?: string;
}

interface Window {
  ethereum?: import("ethers").Eip1193Provider & {
    on?: (event: string, handler: (...args: unknown[]) => void) => void;
    removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  };
}
