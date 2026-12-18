// Static checks that need no Hardhat runtime. Run after `npm run build`:  npm run test:static
// Covers: A60 (no SELFDESTRUCT or DELEGATECALL in the vault implementation), the static part of A31 (no `unchecked`
// in timing or lifecycle code), the ABI part of A36 (no token-list mutators, no admin surface) and the "no hidden
// administrator" rule. Uses only Node's built-in test runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ARTIFACTS = "artifacts/contracts";

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json")) yield p;
  }
}

function loadArtifact(contractName) {
  assert.ok(existsSync(ARTIFACTS), `no ${ARTIFACTS}: run "npm run build" first`);
  for (const f of walk(ARTIFACTS)) {
    if (f.includes("test-support") || f.includes(".t.sol")) continue;
    const a = JSON.parse(readFileSync(f, "utf8"));
    if (a.contractName === contractName) return a;
  }
  assert.fail(`artifact for ${contractName} not found`);
}

/** Walks runtime bytecode opcode by opcode, skipping PUSH immediates, and returns the opcodes found. */
function opcodesOf(hex) {
  let bytes = Buffer.from(hex.replace(/^0x/, ""), "hex");
  // strip the CBOR metadata trailer: the last two bytes hold its length
  const metaLen = bytes.readUInt16BE(bytes.length - 2);
  bytes = bytes.subarray(0, bytes.length - 2 - metaLen);
  const found = new Set();
  for (let i = 0; i < bytes.length; i++) {
    const op = bytes[i];
    found.add(op);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f; // PUSH1..PUSH32 immediates
  }
  return found;
}

test("A60: the vault implementation contains no SELFDESTRUCT and no DELEGATECALL", () => {
  const ops = opcodesOf(loadArtifact("InheritanceVault").deployedBytecode);
  assert.ok(!ops.has(0xff), "SELFDESTRUCT (0xff) found in InheritanceVault runtime code");
  assert.ok(!ops.has(0xf4), "DELEGATECALL (0xf4) found in InheritanceVault runtime code");
});

test("A31: no `unchecked` block in timing, lifecycle, guardian or vault code", () => {
  for (const f of ["TimingLib.sol", "TokenProbeLib.sol", "GuardianModule.sol", "InheritanceVault.sol"]) {
    const src = readFileSync(join("contracts", f), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/\bunchecked\b/.test(src), `${f} contains an unchecked block`);
  }
});

test("A36: the factories expose no function that can change the curated token list or administer anything", () => {
  const allowed = new Set([
    "MAX_SUPPORTED_TOKENS", "implementation", "isVault", "isSupportedToken", "supportedTokens", "securityProfile",
    "bounds", "createVault", "vaultsOf", "vaultCount", "vaultAt",
  ]);
  for (const name of ["ProductionVaultFactory", "DemoVaultFactory"]) {
    const abi = loadArtifact(name).abi.filter((x) => x.type === "function").map((x) => x.name);
    for (const fn of abi) assert.ok(allowed.has(fn), `${name} exposes unexpected function ${fn}`);
  }
});

test("no hidden administrator: the vault ABI has no ownership transfer, pause, upgrade or arbitrary-destination withdrawal", () => {
  const abi = loadArtifact("InheritanceVault").abi.filter((x) => x.type === "function");
  const names = abi.map((x) => x.name.toLowerCase());
  for (const banned of ["transferownership", "renounceownership", "pause", "unpause", "upgradeto", "upgradetoandcall", "setowner", "sweep", "rescue", "emergency"]) {
    assert.ok(!names.some((n) => n.includes(banned)), `vault ABI contains a function matching "${banned}"`);
  }
  for (const fn of abi.filter((x) => x.name === "withdrawETH" || x.name === "withdrawToken")) {
    assert.ok(!fn.inputs.some((i) => i.type === "address" && i.name !== "token"), `${fn.name} accepts a destination address`);
  }
});

test("the legacy registry stores and exposes no CID, key or release-flag surface", () => {
  const abi = loadArtifact("LegacyManager").abi.filter((x) => x.type === "function").map((x) => x.name.toLowerCase());
  for (const banned of ["cid", "key", "release", "recipient", "beneficiary"]) {
    assert.ok(!abi.some((n) => n.includes(banned)), `LegacyManager exposes a function matching "${banned}"`);
  }
});
