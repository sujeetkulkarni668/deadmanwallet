import { network } from "hardhat";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Live smoke-test against a deployed DeadMan's Wallet environment (local or Sepolia).
 * Reads contracts/deployments/<chainId>.json, creates a production vault, deposits test ETH,
 * sets beneficiaries & guardians, performs a check-in, and records a LegacyManager commitment.
 */
async function main() {
  const { ethers } = await network.getOrCreate();
  const [owner] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  const chainId = Number(net.chainId);

  const depPath = resolve(import.meta.dirname, `../deployments/${chainId}.json`);
  if (!existsSync(depPath)) {
    throw new Error(`No deployment record found at ${depPath}. Run deploy first.`);
  }
  const dep = JSON.parse(readFileSync(depPath, "utf8")) as {
    contracts: { productionFactory: string; productionLegacyManager: string };
  };

  const code = await ethers.provider.getCode(dep.contracts.productionFactory);
  if (code === "0x") {
    throw new Error(
      `No contract code at ${dep.contracts.productionFactory} on chainId ${chainId}. ` +
        `If using Hardhat local, run a persistent node ('npx hardhat node') and pass '--network localhost' or run against '--network sepolia'.`,
    );
  }

  const factory = await ethers.getContractAt("ProductionVaultFactory", dep.contracts.productionFactory);
  const legacy = await ethers.getContractAt("LegacyManager", dep.contracts.productionLegacyManager);

  const DAY = 86400n;
  const timings = {
    checkInInterval: 30n * DAY,
    warningWindow: 3n * DAY,
    gracePeriod: 14n * DAY,
    challengePeriod: 7n * DAY,
  };

  console.log(`Creating production vault on chainId ${chainId} via ${dep.contracts.productionFactory}...`);
  const createTx = await factory.connect(owner).createVault(timings);
  const createRcpt = await createTx.wait();
  const createdLog = createRcpt!.logs
    .map((l) => {
      try {
        return factory.interface.parseLog(l);
      } catch {
        return null;
      }
    })
    .find((p) => p?.name === "VaultCreated");

  const vaultAddr = createdLog!.args.vault as string;
  console.log(`Vault created: ${vaultAddr} (tx: ${createRcpt!.hash})`);

  const vault = await ethers.getContractAt("InheritanceVault", vaultAddr);

  const depTx = await owner.sendTransaction({ to: vaultAddr, value: ethers.parseEther("0.001") });
  const depRcpt = await depTx.wait();
  console.log(`Deposited 0.001 ETH (tx: ${depRcpt!.hash})`);

  const ben1 = "0x000000000000000000000000000000000000dEaD";
  const setBenTx = await vault.connect(owner).setBeneficiaries([ben1], [10000]);
  await setBenTx.wait();
  console.log(`Beneficiaries configured (tx: ${setBenTx.hash})`);

  const g1 = "0x0000000000000000000000000000000000000001";
  const g2 = "0x0000000000000000000000000000000000000002";
  const g3 = "0x0000000000000000000000000000000000000003";
  const setGuardTx = await vault.connect(owner).setGuardians([g1, g2, g3], 2);
  await setGuardTx.wait();
  console.log(`Guardians configured (tx: ${setGuardTx.hash})`);

  const checkInTx = await vault.connect(owner).checkIn();
  await checkInTx.wait();
  console.log(`Owner check-in completed (tx: ${checkInTx.hash})`);

  const manifestHash = ethers.keccak256(ethers.toUtf8Bytes(`verify-${Date.now()}`));
  const commitTx = await legacy.connect(owner).commit(vaultAddr, manifestHash);
  await commitTx.wait();
  console.log(`Legacy commitment recorded (tx: ${commitTx.hash})`);

  const stage = await vault.stage();
  const bal = await ethers.provider.getBalance(vaultAddr);
  console.log(`Verified state: stage=${stage}, balance=${ethers.formatEther(bal)} ETH`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
