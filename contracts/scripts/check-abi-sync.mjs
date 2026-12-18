import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Interface } from "ethers";

const root = resolve(import.meta.dirname, "../..");
const sharedAbi = JSON.parse(readFileSync(resolve(root, "shared/constants/abi.json"), "utf8"));

const artifactMap = {
  vault: "contracts/artifacts/contracts/InheritanceVault.sol/InheritanceVault.json",
  factory: "contracts/artifacts/contracts/ProductionVaultFactory.sol/ProductionVaultFactory.json",
  legacy: "contracts/artifacts/contracts/LegacyManager.sol/LegacyManager.json",
};

let failed = false;

for (const [key, relPath] of Object.entries(artifactMap)) {
  const fullPath = resolve(root, relPath);
  if (!existsSync(fullPath)) {
    console.error(`Missing compiled artifact: ${relPath}. Run 'npm run build' first.`);
    process.exit(1);
  }
  const artifact = JSON.parse(readFileSync(fullPath, "utf8"));
  const compiled = new Interface(artifact.abi);
  const shared = new Interface(sharedAbi[key]);

  for (const fn of shared.fragments) {
    if (fn.type === "function") {
      try {
        compiled.getFunction(fn.format("sighash"));
      } catch {
        console.error(`[${key}] Missing function in compiled artifact: ${fn.format("full")}`);
        failed = true;
      }
    } else if (fn.type === "event") {
      try {
        compiled.getEvent(fn.format("sighash"));
      } catch {
        console.error(`[${key}] Missing event in compiled artifact: ${fn.format("full")}`);
        failed = true;
      }
    }
  }
  console.log(`[${key}] Verified ${shared.fragments.length} ABI entries against compiled artifact.`);
}

if (failed) {
  process.exit(1);
}
console.log("ABI sync check passed.");
