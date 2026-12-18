import { existsSync } from "node:fs";
import { defineConfig } from "hardhat/config";
import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const sepoliaRpcUrl = process.env.SEPOLIA_RPC_URL ?? "";
const deployerPrivateKey = process.env.DEPLOYER_PRIVATE_KEY ?? "";
const etherscanApiKey = process.env.ETHERSCAN_API_KEY ?? "";

// Compiler pin: one exact Solidity version and an explicit EVM target.
// The compiler's default EVM version has changed between releases, so evmVersion is never left implicit.
// Before changing the version, check the compiler's published known-bugs list.
export default defineConfig({
  plugins: [hardhatToolboxMochaEthers],
  solidity: {
    version: "0.8.34",
    settings: {
      evmVersion: "cancun",
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    ...(sepoliaRpcUrl
      ? {
          sepolia: {
            type: "http",
            url: sepoliaRpcUrl,
            accounts: deployerPrivateKey ? [deployerPrivateKey] : [],
          },
        }
      : {}),
  },
  verify: {
    etherscan: {
      apiKey: etherscanApiKey,
    },
  },
});
