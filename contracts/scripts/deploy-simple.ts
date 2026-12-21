import { network } from "hardhat";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

async function main() {
  const { ethers } = await network.getOrCreate();
  const [deployer] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  const chainId = Number(net.chainId);

  console.log(`Deploying DeadMansWallet with ${deployer.address} on chainId ${chainId}...`);
  const Factory = await ethers.getContractFactory("DeadMansWallet");
  const contract = await Factory.deploy();
  const rcpt = await contract.deploymentTransaction()!.wait();
  const address = await contract.getAddress();

  console.log(`DeadMansWallet deployed: ${address} (tx: ${rcpt!.hash}, block: ${rcpt!.blockNumber})`);

  const outDir = resolve(import.meta.dirname, "../deployments");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    resolve(outDir, `simple-${chainId}.json`),
    JSON.stringify({ chainId, address, txHash: rcpt!.hash, blockNumber: rcpt!.blockNumber, deployer: deployer.address }, null, 2) + "\n",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
