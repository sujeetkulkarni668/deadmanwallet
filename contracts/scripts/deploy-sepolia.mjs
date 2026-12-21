import fs from "node:fs";
import path from "node:path";
import { ContractFactory, JsonRpcProvider, Wallet } from "ethers";

const root = path.resolve(import.meta.dirname, "..");
const envPath = path.join(root, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}

const rpcUrl = process.env.SEPOLIA_RPC_URL;
const pk = process.env.DEPLOYER_PRIVATE_KEY;
if (!rpcUrl || !pk) {
  console.error("Missing SEPOLIA_RPC_URL or DEPLOYER_PRIVATE_KEY in contracts/.env");
  process.exit(1);
}

const artifactPath = path.join(root, "build", "DeadMansWallet.json");
if (!fs.existsSync(artifactPath)) {
  console.error("Run `npm --prefix contracts run build` first.");
  process.exit(1);
}

const { abi, bytecode } = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
const provider = new JsonRpcProvider(rpcUrl, 11155111);
const signer = new Wallet(pk, provider);

console.log(`Deploying DeadMansWallet with ${signer.address} on Sepolia (11155111)...`);
const factory = new ContractFactory(abi, bytecode, signer);
const contract = await factory.deploy();
const tx = contract.deploymentTransaction();
await contract.waitForDeployment();
const address = await contract.getAddress();
const receipt = await tx.wait();

const out = {
  chainId: 11155111,
  address,
  txHash: tx.hash,
  blockNumber: receipt?.blockNumber ?? 0,
  deployer: signer.address,
};

const deployDir = path.join(root, "deployments");
fs.mkdirSync(deployDir, { recursive: true });
fs.writeFileSync(path.join(deployDir, "simple-11155111.json"), JSON.stringify(out, null, 2));
console.log(`DeadMansWallet deployed: ${address} (tx: ${tx.hash}, block: ${out.blockNumber})`);
