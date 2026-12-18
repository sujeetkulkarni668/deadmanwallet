// Reports deployed (runtime) and creation (init) bytecode sizes for production contracts and
// fails if a limit is exceeded. Run after `npm run build`:  npm run size
//   EIP-170  runtime limit : 24,576 bytes
//   EIP-3860 initcode limit: 49,152 bytes
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "artifacts/contracts";
const RUNTIME_LIMIT = 24_576;
const INITCODE_LIMIT = 49_152;

if (!existsSync(ROOT)) {
  console.error(`No ${ROOT} directory. Run "npm run build" first.`);
  process.exit(2);
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.name.endsWith(".json") && !entry.name.endsWith(".dbg.json")) yield path;
  }
}

const byteLength = (hex) => (typeof hex === "string" && hex.startsWith("0x") ? (hex.length - 2) / 2 : 0);
const rows = [];

for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file);
  if (rel.includes("test-support") || rel.includes(".t.sol")) continue; // tests and mocks are never deployed
  let artifact;
  try {
    artifact = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    continue;
  }
  const runtime = byteLength(artifact.deployedBytecode);
  const init = byteLength(artifact.bytecode);
  if (runtime === 0 && init === 0) continue; // interfaces and pure-internal libraries
  rows.push({ name: artifact.contractName ?? rel, runtime, init });
}

rows.sort((a, b) => a.name.localeCompare(b.name));
let failed = false;
console.log("contract".padEnd(32), "runtime".padStart(9), "limit".padStart(8), "initcode".padStart(10), "limit".padStart(8));
for (const r of rows) {
  const flags = [];
  if (r.runtime > RUNTIME_LIMIT) { flags.push("RUNTIME TOO LARGE"); failed = true; }
  else if (r.runtime > RUNTIME_LIMIT * 0.9) flags.push("runtime >90% of limit");
  if (r.init > INITCODE_LIMIT) { flags.push("INITCODE TOO LARGE"); failed = true; }
  else if (r.init > INITCODE_LIMIT * 0.9) flags.push("initcode >90% of limit");
  console.log(r.name.padEnd(32), String(r.runtime).padStart(9), String(RUNTIME_LIMIT).padStart(8), String(r.init).padStart(10), String(INITCODE_LIMIT).padStart(8), flags.join("; "));
}
if (rows.length === 0) console.log("(no deployable production contracts found yet)");
process.exit(failed ? 1 : 0);
