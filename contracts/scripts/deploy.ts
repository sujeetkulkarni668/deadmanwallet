import { network } from "hardhat";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Deploys DeadMan's Wallet factories and LegacyManager, recording full deployment
 * provenance (addresses, tx hashes, block numbers, implementation addresses, compiler settings).
 *
 * Environment variables:
 *   SUPPORTED_TOKENS   Optional comma-separated list of ERC-20 token addresses for ProductionVaultFactory.
 *                      On local Hardhat (31337), if unset, deploys a MockERC20 for testing.
 */
async function main() {
  const { ethers } = await network.getOrCreate();
  const [deployer] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  const chainId = Number(net.chainId);

  console.log(`Deploying with ${deployer.address} on chainId ${chainId}...`);

  const envTokens = (process.env.SUPPORTED_TOKENS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let mockToken: { address: string; txHash: string; blockNumber: number } | null = null;
  const supportedTokens = [...envTokens];

  if (chainId === 31337 && supportedTokens.length === 0) {
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const mock = await MockERC20.deploy("Test USD", "TUSD");
    const rcpt = await mock.deploymentTransaction()!.wait();
    const addr = await mock.getAddress();
    mockToken = { address: addr, txHash: rcpt!.hash, blockNumber: rcpt!.blockNumber };
    supportedTokens.push(addr);
    console.log(`Deployed local MockERC20 (TUSD): ${addr} (tx: ${rcpt!.hash}, block: ${rcpt!.blockNumber})`);
  }

  const ProductionVaultFactory = await ethers.getContractFactory("ProductionVaultFactory");
  const productionFactory = await ProductionVaultFactory.deploy(supportedTokens);
  const prodRcpt = await productionFactory.deploymentTransaction()!.wait();
  const prodAddress = await productionFactory.getAddress();
  const prodImplAddress = await productionFactory.implementation();
  console.log(`ProductionVaultFactory:        ${prodAddress} (tx: ${prodRcpt!.hash}, block: ${prodRcpt!.blockNumber})`);
  console.log(`InheritanceVault (Prod Impl):  ${prodImplAddress}`);

  const LegacyManager = await ethers.getContractFactory("LegacyManager");
  const prodLegacy = await LegacyManager.deploy(prodAddress);
  const prodLegacyRcpt = await prodLegacy.deploymentTransaction()!.wait();
  const prodLegacyAddress = await prodLegacy.getAddress();
  console.log(`LegacyManager (Prod):          ${prodLegacyAddress} (tx: ${prodLegacyRcpt!.hash}, block: ${prodLegacyRcpt!.blockNumber})`);

  let demoRecord: {
    factory: { address: string; txHash: string; blockNumber: number };
    implementation: string;
    legacyManager: { address: string; txHash: string; blockNumber: number };
  } | null = null;

  if (chainId === 31337 || chainId === 11155111) {
    const DemoVaultFactory = await ethers.getContractFactory("DemoVaultFactory");
    const demoFactory = await DemoVaultFactory.deploy(supportedTokens);
    const demoRcpt = await demoFactory.deploymentTransaction()!.wait();
    const demoAddress = await demoFactory.getAddress();
    const demoImplAddress = await demoFactory.implementation();
    console.log(`DemoVaultFactory:              ${demoAddress} (tx: ${demoRcpt!.hash}, block: ${demoRcpt!.blockNumber})`);
    console.log(`InheritanceVault (Demo Impl):  ${demoImplAddress}`);

    const demoLegacy = await LegacyManager.deploy(demoAddress);
    const demoLegacyRcpt = await demoLegacy.deploymentTransaction()!.wait();
    const demoLegacyAddress = await demoLegacy.getAddress();
    console.log(`LegacyManager (Demo):          ${demoLegacyAddress} (tx: ${demoLegacyRcpt!.hash}, block: ${demoLegacyRcpt!.blockNumber})`);

    demoRecord = {
      factory: { address: demoAddress, txHash: demoRcpt!.hash, blockNumber: demoRcpt!.blockNumber },
      implementation: demoImplAddress,
      legacyManager: { address: demoLegacyAddress, txHash: demoLegacyRcpt!.hash, blockNumber: demoLegacyRcpt!.blockNumber },
    };
  }

  const record = {
    chainId,
    network: chainId === 11155111 ? "sepolia" : chainId === 31337 ? "hardhat" : net.name,
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    compiler: {
      solidityVersion: "0.8.34",
      evmVersion: "cancun",
      optimizer: { enabled: true, runs: 200 },
    },
    supportedTokens,
    contracts: {
      productionFactory: prodAddress,
      productionFactoryTx: prodRcpt!.hash,
      productionFactoryBlock: prodRcpt!.blockNumber,
      productionVaultImplementation: prodImplAddress,
      productionLegacyManager: prodLegacyAddress,
      productionLegacyManagerTx: prodLegacyRcpt!.hash,
      productionLegacyManagerBlock: prodLegacyRcpt!.blockNumber,
      demoFactory: demoRecord?.factory.address ?? null,
      demoFactoryTx: demoRecord?.factory.txHash ?? null,
      demoFactoryBlock: demoRecord?.factory.blockNumber ?? null,
      demoVaultImplementation: demoRecord?.implementation ?? null,
      demoLegacyManager: demoRecord?.legacyManager.address ?? null,
      demoLegacyManagerTx: demoRecord?.legacyManager.txHash ?? null,
      demoLegacyManagerBlock: demoRecord?.legacyManager.blockNumber ?? null,
      mockToken: mockToken?.address ?? null,
    },
  };

  const outDir = resolve(import.meta.dirname, "../deployments");
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `${chainId}.json`);
  writeFileSync(outPath, JSON.stringify(record, null, 2) + "\n");
  console.log(`Wrote deployment record to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
