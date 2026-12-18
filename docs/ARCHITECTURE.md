# DeadMan's Wallet — Architecture (Revision 3.1)

> **Status: design only. Nothing has been compiled, tested or audited.** Code snippets below are illustrative pseudocode, not compiled Solidity. Threats, race analysis, test plan and unresolved risks live in [SECURITY.md](./SECURITY.md).

## 0. What changed in revision 3

| # | Change | Spec |
|---|---|---|
| 1 | Timing invariants: `0 < warningWindow < checkInInterval`, positive grace and challenge, upper bounds, overflow-free arithmetic, atomic `setTimings` | §9 R3-1 |
| 2 | **Correction:** a balance-delta check does **not** reject rebasing tokens. Rebasing tokens are excluded by an immutable curated allowlist | §9 R3-2 |
| 3 | `claimETHTo` / `claimTokenTo` evaluated and included in a minimal form (approved) | §9 R3-3 |
| 4 | Exact snapshot probe spec: return-data validation, gas cap, EIP-150 starvation guard, permanent `FAILED` semantics | §9 R3-4 |
| 5 | Atomic clone creation and initialization, shown step by step | §9 R3-5 |
| 6 | Digital Legacy reworded to "Planned for v1"; Argon2id parameters for the recovery kit | §9 R3-6 |
| 7 | Finalization race: exact frontend warning, confirmation and relayer behaviour | §9 R3-7 |
| 8 | Legacy commitments bound to chain, registry, vault, owner, sequence and version | §9 R3-8 |

Two defects in revision 2 were found while writing this revision and are fixed here: the incorrect rebasing claim (R3-2), and a gas-starvation weakness in the gas-capped probe, where a caller could underfund `finalize()` so honest tokens were marked `FAILED` (R3-4).

## 0.1 Revision 3.1 amendments

Every approval requested in revision 3 and in the Phase 2 Stage 1 analysis is resolved by the project owner's final build instructions. The changes below are now part of the specification. Nothing has been compiled, tested or audited.

| Item | Resolution |
|---|---|
| X1 | Token probe words are full `uint256`. There is no `uint128` limit. Any 32-byte word is a valid snapshot, including zero and `type(uint256).max`. Probe failure reasons are `NO_CODE`, `CALL_FAILED`, `BAD_SIZE`. |
| X2, G3 | `BALANCE_GAS_CAP` (100,000) and `PROBE_GAS_MARGIN` (30,000) are **provisional**. They are not declared calibrated until real measurements from the developer's environment are recorded (measurement tests, A48, A52). |
| X3 | Any suggested priority fee is user-configurable, has a user-visible maximum, and the UI never claims a fee multiplier guarantees transaction ordering. |
| G1 | Guardians are managed only through atomic `setGuardians(address[] guardians, uint8 threshold)`: empty, or 3 to 7 members with `2 ≤ threshold ≤ count − 1`. New invariant I9 (SECURITY §4.1). |
| G2 | The EVM target is pinned to `cancun` in the compiler settings. Chains without Cancun support are out of scope. |
| G4 | The factory constructor deploys and locks the vault implementation. A size check runs after every build (runtime 24,576 bytes, initcode 49,152 bytes). |
| G5, D11 | Hardhat 3 is the only test framework: Solidity tests (`*.t.sol`, forge-std cheatcodes) for unit, fuzz and invariant tests; TypeScript (Mocha + ethers) for transaction ordering, gas sweeps and bytecode scans. Foundry is not used. |
| G6 to G12 | Enum zero values are invalid (`SecurityProfile.UNSET`, `TokenStatus.NONE`); each beneficiary needs at least 1 bps and an empty list clears; a zero-amount claim reverts `NothingToClaim` without setting the flag; `depositToken` is open to any caller for allowlisted tokens, the received delta must equal the amount, and `receive()` is the ETH deposit path; withdrawals pay only the owner; `advance()` emits `StageAdvanced` only when the recorded stage changes; the factory token list has at most 32 entries, no zero or duplicate addresses and each has code. |
| G13, G20, G21 | R3-5 wording corrected; only `@openzeppelin/contracts` is used (no `contracts-upgradeable`); the registry rule is `!vault.executed()`. |

## 1. Repository inspection

- Greenfield: nothing was uploaded, so there is no existing code to preserve.
- Sandbox limit: Node 22 is present but the npm registry is unreachable, so Hardhat and the Solidity compiler cannot be installed in this chat. **All compile, test and deploy steps must run on your machine or in a network-enabled environment such as Claude Code.** Results are reported only after real execution.

## 2. Layout

```
deadmans-wallet/
├─ contracts/                  Hardhat project (Solidity, OpenZeppelin 5.x)
│  ├─ contracts/
│  │  ├─ VaultFactoryBase.sol, ProductionVaultFactory.sol, DemoVaultFactory.sol
│  │  ├─ InheritanceVault.sol  (inherits GuardianModule)
│  │  ├─ modules/GuardianModule.sol
│  │  ├─ TimingLib.sol, TokenProbeLib.sol, GuardianModule.sol, VaultTypes.sol, interfaces/
│  │  ├─ LegacyManager.sol     (bound-commitment registry only)
│  │  └─ interfaces/
│  ├─ contracts/tests/         *.t.sol Solidity unit, fuzz and invariant tests (Hardhat 3 default location)
│  ├─ test/                    TypeScript tests (ordering, gas sweep, static checks)
│  ├─ contracts/test-support/  hostile and rebasing tokens, harnesses: test-only, never deployed
│  └─ scripts/{deploy.ts,verify.ts}
├─ backend/                    Express + TS + Prisma + PostgreSQL
├─ frontend/                   React + TS + Vite + Tailwind + shadcn/ui
│  └─ src/{pages,components,hooks,lib/{chain,legacy-crypto}}
├─ shared/                     ABIs, types, deployments.json (factory and registry list)
├─ docs/                       ARCHITECTURE, SECURITY, API, DEPLOYMENT
└─ docker-compose.yml, README.md, .env.example
```

## 3. Decisions

`NEW` and `REVISED` mark changes from revision 2. All previously pending approvals are resolved in §0.1.

| # | Decision | Why |
|---|---|---|
| D1 | Factories deploy **EIP-1167 clones** of one `InheritanceVault` implementation. No proxy admin, no upgrades, no `selfdestruct` or `delegatecall` in the implementation. | One implementation to audit, no admin who can alter a vault. |
| D2 | **GuardianModule is inherited** by the vault. | Votes gate state transitions; one address, no cross-contract trust boundary. |
| D3 `REVISED` | **LegacyManager is a per-factory registry of bound commitments only** (R3-8). No CIDs, keys, envelopes, beneficiary links or release flag. | Nothing sensitive is published; no replay across vaults, chains or registries. |
| D4 | **Stage is derived from timestamps and stored flags.** Recovery resets `lastCheckIn`. `advance()` is permissionless and only emits events. | Correct even if the backend is down or hostile. |
| D5 | **Atomic beneficiary updates** (`setBeneficiaries`), sum exactly 10,000 bps. | Allocation invariant holds in every reachable state. |
| D6 `REVISED` | **`finalize()` snapshots ETH and every allowlisted token atomically** using the probe in R3-4. Entitlements read only stored snapshots. | No dependence on claim timing or post-finalization balances. |
| D7 `REVISED` | **Immutable curated token list** fixed at factory construction (R3-2). Vault owners allowlist a subset, **max 8** per vault. Deposits use `SafeERC20` plus a balance-delta check that detects only transfer-time fees. | Rebasing and exotic tokens are excluded by curation, not by an on-chain test that cannot detect them. |
| D8 | **Separate `ProductionVaultFactory` and `DemoVaultFactory`**, compile-time floors, demo factory chain-gated. | A weak configuration cannot be deployed by mistake. |
| D9 | Backend is notifier plus optional gas-only relayer limited to `advance()`. **It never calls `finalize()`** (R3-7). | A compromised backend cannot move funds or accelerate execution. |
| D10 | Frontend reads the chain directly and verifies vaults against `deployments.json`. | No hidden backend dependency; no look-alike vault. |
| D11 `RESOLVED` | **Hardhat 3 is the only test framework.** Solidity tests (`*.t.sol`, forge-std cheatcodes) for unit, fuzz and invariant tests; TypeScript (Mocha + ethers) for transaction ordering, gas sweeps and bytecode scans. Foundry is not used. | Fewer tools; Hardhat 3 supports fuzz and invariant tests in Solidity. |
| D12 | Chainlink Automation out of scope for v1. | Core mechanism first. |
| D13 | **Guardians and beneficiaries are mutually exclusive**. | No guardian has a direct financial stake. |
| D14 | **Quorum:** threshold ≥ 2 and guardian count ≥ threshold + 1, so a valid non-empty guardian set has 3 to 7 members. Guardians are set only through atomic `setGuardians(address[], uint8)`; an empty set is allowed but can never reach quorum. | No single guardian controls the process; one missing guardian cannot block it; no transient invalid guardian state. |
| D15 | **No owner-key recovery in the protocol.** | Any recovery path is also a takeover path. |
| D16 | **`approve(expectedRound)`**; recovery or guardian-set change increments `reviewRound`. | Stale votes cannot count. |
| D17 `NEW` | **Timing invariants and bounds enforced by one shared `TimingLib`**, used by the factory and the vault; `setTimings` validates the full set atomically and resets `lastCheckIn`. | No transient or invalid timing state; no arithmetic revert that could brick `stage()`. |
| D18 `NEW` | **`claimETHTo` / `claimTokenTo`**: caller must be the beneficiary; recipient is chosen per call; no stored recipient, no signatures. | Lets a beneficiary whose address cannot receive funds still claim. |
| D19 `NEW` | **Clone creation and initialization happen in one factory function**; no separate path creates an uninitialized clone. | Removes the uninitialized-clone takeover window. |
| D20 `NEW` | **Finalize requires a fresh on-chain read, a simulation, and a typed, delayed confirmation**; no combined finalize-and-claim action. | Makes the acknowledged irreversible step deliberate. |

Toolchain: Hardhat 3, one exact Solidity 0.8.x version, `evmVersion = "cancun"` set explicitly, and `@openzeppelin/contracts` 5.x only (no `contracts-upgradeable`; `Initializable` comes from `@openzeppelin/contracts`). Exact versions are pinned by `--save-exact` and the committed lockfile at install time.

## 4. Lifecycle state machine

State: `lastCheckIn`, `Timings {checkInInterval, warningWindow, gracePeriod, challengePeriod}`, `reviewRound`, `approvals[round]`, `quorumReachedAt` (0 if none), `executed`, `securityProfile`. `deadline = lastCheckIn + checkInInterval`. Comparisons are half-open and written additively (R3-1).

| Stage | Derived when | Who can act |
|---|---|---|
| ACTIVE | `now + warningWindow < deadline` | Owner: everything. |
| WARNING | `now + warningWindow ≥ deadline` and `now < deadline` | Same. Backend sends reminders. |
| GRACE_PERIOD | `deadline ≤ now < deadline + grace` | Owner `checkIn()` restores ACTIVE. Deposits allowed. |
| GUARDIAN_REVIEW | `now ≥ deadline + grace`, no quorum | Guardians `approve(round)`. Owner can recover. |
| FINAL_CHALLENGE | `quorumReachedAt` set, `now < quorumReachedAt + challenge` | Owner can recover. Nobody else. |
| CLAIMABLE | `now ≥ quorumReachedAt + challenge`, not executed | Anyone may `finalize()`. Owner can still recover. |
| EXECUTED | `executed == true` | Beneficiaries pull claims. **Irreversible.** |

Rules:

- **One recovery primitive.** `checkIn()` sets `lastCheckIn = now`, clears `quorumReachedAt`, increments `reviewRound`. `cancelInheritance()` is the same reset, callable from GUARDIAN_REVIEW onward, with its own event. Both revert once `executed`.
- **Claims require `executed`**, set only by `finalize()`. Recovery is impossible after it, so no claim can follow a recovery in any ordering.
- **`finalize()` preconditions:** stage CLAIMABLE, beneficiaries sum to 10,000 bps, guardians satisfy D14. A vault with no valid beneficiaries can never execute.
- **Configuration** (beneficiaries, guardians, threshold, token allowlist, `setTimings`) only in ACTIVE or WARNING, never after `executed`. Guardian-set changes increment `reviewRound`. `setTimings` also sets `lastCheckIn = now`, so a timing change can never push a vault into a later stage; it does not need a round bump because no round has votes in ACTIVE or WARNING.
- **Owner withdrawals** (ETH and any ERC-20) work in every stage until `executed`. Only `checkIn()`, `cancelInheritance()` and `setTimings` reset the timer; a withdrawal does not.
- `receive()` reverts once `executed`. Zero address, duplicates, owner-as-beneficiary and owner-as-guardian are rejected. At most 10 beneficiaries (each at least 1 bps; an empty list clears) and 7 guardians. Guardians are set only through atomic `setGuardians(addrs, threshold)`: empty, or 3 to 7 members with `2 ≤ threshold ≤ count − 1`, so the guardian set satisfies D14 in every reachable state (I9).

The full ordering matrix is in SECURITY §4.

## 5. Asset accounting at finalize

1. `finalize()` stores `ethSnapshot = address(this).balance`.
2. For each allowlisted token (≤ 8), in array order, it runs the probe (R3-4) and stores a status and a snapshot.
3. Entitlement is `mulDiv(snapshot, bps, 10000)` from the stored value.
4. Claims are per asset (`claimETH`, `claimToken`, and the `...To` variants), one claim per beneficiary per asset, flag set before transfer, `nonReentrant`.
5. Nothing after `finalize()` reads a live balance to decide an entitlement. Surplus from later transfers or forced ETH is unclaimable.
6. Dust (< beneficiary count units per asset) stays in the vault. Invariant: Σ claims ≤ snapshot.
7. `previewSnapshot()` is a view using the same probe code, for owner and UI visibility before finalization. It is informational and not binding.

## 6. Demo vs production

| | ProductionVaultFactory | DemoVaultFactory |
|---|---|---|
| Chains | Any | Constructor reverts unless chain id is 31337 or 11155111 |
| Min check-in interval | 30 days | 5 minutes |
| Min warning window | 3 days | 1 minute |
| Min grace period | 14 days | 2 minutes |
| Min challenge period | 7 days | 2 minutes |
| Max of each duration | 3650 days | 3650 days |
| Relationship rules | `0 < warning < interval`, grace > 0, challenge > 0 | identical |
| Quorum rules | D14 | D14 |

Values are proposed and fixed in Phase 2; they live in contracts, not config. Each vault stores its profile and bounds and enforces them in every timing path. The UI reads the profile from the vault, shows a persistent **DEMO** banner for demo vaults, defaults to production, and requires an explicit labelled choice for demo. Each factory has its own `LegacyManager`, so demo and production registries never mix. Production-profile vaults on Sepolia are still testnet-only and unaudited.

## 7. Digital Legacy (experimental, **planned for v1**, not built)

- **Planned:** client-side AES-256-GCM encryption in the browser, ciphertext upload to IPFS, a bound on-chain commitment (R3-8), and a passphrase-protected recovery kit (Argon2id, R3-6).
- **Not planned for v1, labelled "Coming later":** any release of decryption keys to beneficiaries. No wrapped keys, envelope CIDs, salts or KDF parameters are published anywhere public. The on-chain stage is never used as a confidentiality gate. Delivering the kit and passphrase to beneficiaries is the owner's off-protocol responsibility, and the UI says so.
- Candidate key-release designs (none chosen, each needs its own review): guardian-held Shamir shares, a conditional-decryption network, or beneficiary-held shares combined with an owner-held share.
- The backend never receives plaintext, passphrases, keys or kits.

## 8. Backend

Unchanged: Postgres via Prisma, `NotificationJob` unique on `(vaultId, kind, deadline)`, `pg-boss` scheduling, indexer with confirmation depth and cursor, Sign-In With Ethereum, metadata only. Added: jobs record the vault's profile so demo and production never mix; the relayer is restricted to the `advance()` selector (R3-7); FINAL_CHALLENGE reminders at quorum, midpoint and final quarter. Email is best effort and never a contract dependency.

## 9. Revision 3 specifications

Test IDs refer to the canonical plan in SECURITY §11. Every test is a requirement for Phase 2 and none has been written or run.

### R3-1 Timing invariants and safe arithmetic

**Rationale.** If `warningWindow ≥ checkInInterval` the vault is born in WARNING or has no ACTIVE period. A zero grace or challenge removes the owner's recovery window. An arithmetic revert inside `stage()` would brick every function that reads it.

**Constraints.**
- `TimingLib.validate(timings, bounds)` is the single validator, used by the factory (creation) and the vault (`initialize`, `setTimings`).
- Enforced: `bounds.minInterval ≤ checkInInterval ≤ MAX_DURATION`; `0 < warningWindow < checkInInterval` and `warningWindow ≥ bounds.minWarning`; `grace ≥ bounds.minGrace` and `> 0`; `challenge ≥ bounds.minChallenge` and `> 0`; each duration ≤ `MAX_DURATION` (3650 days). Distinct custom errors per rule.
- Timestamps and durations are stored as `uint64`. All arithmetic is checked (no `unchecked` blocks in timing code). Because every duration is bounded and block timestamps are small, no sum can overflow `uint64`, so `stage()` cannot revert from arithmetic.
- No subtraction on timestamps: boundaries are tested additively (`now + warningWindow >= deadline`), so underflow is impossible.
- `setTimings(full set)` validates the complete set atomically and resets `lastCheckIn`.

**Required tests:** A24–A31 (invalid relationships, floors and maxima in both profiles, all-maximum durations, boundary at −1/0/+1 second, atomic `setTimings`, fuzzed stage monotonicity, extreme timestamps).

### R3-2 ERC-20 rebasing and the curated allowlist

**Correction.** Revision 2 said the balance-delta check rejects rebasing tokens. That was wrong. The check compares a vault balance before and after one `transferFrom`. It can detect a token that takes a fee on that transfer. It cannot detect rebasing (balances that change between or without transfers), a token that later becomes fee-bearing or rebasing, admin changes, or tokens sent directly to the vault. A rebasing token passes it.

**Rationale.** A downward rebase after finalization breaks the snapshot guarantee for that token: first claimers can be paid in full while later claimers' transfers fail.

**Constraints.**
- The factory takes a token list in its constructor (no zero or duplicate addresses, each with code, at most 32 entries, may be empty) and stores it immutably. `isSupportedToken(token)` is the only reader; no function adds or removes tokens. A vault's `addToken` requires `factory.isSupportedToken(token)`, a contract with code, and a working `balanceOf` probe.
- Curation criteria (documented in SECURITY §5, applied by humans before deployment): standard ERC-20 semantics; **non-rebasing**; no transfer fees; no transfer hooks or callbacks; admin features (pause, blacklist, upgrade) are allowed only as a documented per-token trust assumption.
- The balance-delta check stays as defense in depth for transfer-time fees only, and is documented as such.
- Trade-off: adding a token needs a new factory deployment. Curation can still be wrong; a rebasing token that slips through harms only itself (isolation) and is covered by U13.

**Required tests:** A32–A36 (rebasing mock rejected by a factory that excludes it; delta check *passes* for a rebasing mock on a test-only factory that includes it; downward rebase after finalization; upward rebase; fee-on-transfer deposit rejected; curated list immutable).

### R3-3 Beneficiary claim destinations (evaluation and proposal)

**Options.** (a) No redirection. (b) `claimETHTo(recipient)` and `claimTokenTo(token, recipient)` called by the beneficiary. (c) Signature-based delegated claims through a relayer.

| | Benefit | Risk |
|---|---|---|
| (a) | Simplest; funds always go to the registered address | A beneficiary whose address cannot receive (contract wallet rejecting ETH, token-blacklisted address, retired wallet that still signs) has a permanently stuck share |
| (b) | Fixes those stuck-share cases; lets a beneficiary claim from a hot wallet to cold storage | A malicious or compromised frontend could swap the recipient; one more code path |
| (c) | Gasless claims | Signature phishing, replay and relayer trust. **Rejected** for v1 |

**Decision (approved): include (b), in minimal form.** It does not help a beneficiary who has *lost* their key (U5), because the caller must still be the beneficiary.

**Constraints.**
- `msg.sender` must be a beneficiary with an unclaimed entitlement for that asset. The recipient is chosen per call; nothing is stored, so there is no `setRecipient` and no persistent redirection.
- Recipient must not be `address(0)` or the vault itself. A recipient that reverts reverts the whole claim, and the claimed flag rolls back so the beneficiary can retry with another recipient.
- `claimETH()` and `claimToken(token)` call the same internal function with `recipient = msg.sender`. The plain functions stay the default in the UI; `...To` sits under an explicit "send to a different address" control that shows the full address and requires re-entering it.
- Flag set before transfer, `nonReentrant`, one claim per beneficiary per asset (a second claim to another recipient reverts). Event `Claimed(beneficiary, recipient, asset, amount)`.
- Owner, guardians, and third parties have no way to claim on a beneficiary's behalf.

**Required tests:** A37–A42.

### R3-4 Snapshot probe: exact specification and permanent FAILED semantics

**Rationale.** One malicious, paused or malformed token must not block `finalize()` and lock ETH and every other token. Separately, the person calling `finalize()` controls the transaction gas limit.

**The probe** (illustrative pseudocode, not compiled):

```
status = NONE; balance = 0
require(gasleft() >= BALANCE_GAS_CAP * 64 / 63 + PROBE_GAS_MARGIN)   // else revert InsufficientGas
assembly:
  mstore(ptr, 0x70a08231 << 224); mstore(ptr+4, address(this))
  ok := staticcall(BALANCE_GAS_CAP, token, ptr, 0x24, out, 0x20)    // copies at most 32 bytes
  size := returndatasize()
if extcodesize(token) == 0 -> FAILED(NO_CODE)
if !ok                  -> FAILED(CALL_FAILED)    // revert, or callee used its full gas cap
else if size != 32      -> FAILED(BAD_SIZE)       // covers empty, short, long, return-data bombs
else                    -> SNAPSHOTTED(word)      // any uint256 word is valid, including 0 and type(uint256).max
```

**Specification.**
- **Call shape:** assembly `staticcall` only; no high-level `try/catch`. Output buffer is exactly 32 bytes and `returndatacopy` is never used, so a hostile return-data blob is never copied. Success requires `returndatasize() == 32` exactly, checked via the opcode, because an empty return would otherwise read as a balance of 0.
- **Gas cap:** `BALANCE_GAS_CAP = 100_000` per token and `PROBE_GAS_MARGIN = 30_000` are **provisional** until measured in the developer's environment with the measurement tests and A48/A52. The cap is not declared calibrated until real results are recorded. Worst case for 8 tokens is bounded and measured in tests rather than assumed.
- **EIP-150 starvation guard:** a call forwards at most 63/64 of remaining gas. If the caller supplies too little gas, an honest token could run out inside the call and be marked `FAILED` through no fault of its own. So before each probe the contract requires enough gas for the callee to receive the full cap plus a margin for the cold-access cost and this token's bookkeeping; otherwise the **whole `finalize()` reverts** with `InsufficientGas` and can be retried. A token is marked `FAILED` for running out of gas only when it had its full cap. The exact margin constants are calibrated by the gas-sweep test (A48); the guard's shape is the specification.
- **Malformed-response table:**

| Response | Result |
|---|---|
| Call reverts (any revert data) | `FAILED` |
| Callee exhausts its full gas cap | `FAILED` |
| `returndatasize() == 0` (no code, no function) | `FAILED` |
| `returndatasize() != 32` (shorter, longer, bomb) | `FAILED` |
| Word `== type(uint256).max` (or any other word) | `SNAPSHOTTED(word)`; claims for an absurd balance can only revert on insufficient balance, isolated to that token |
| Word `== 0` | `SNAPSHOTTED(0)` (no entitlement, not a failure) |
| Size 32, word in range | `SNAPSHOTTED(word)` |

- **Permanent semantics:** statuses and snapshots are written once inside `finalize()` and no function can write them again. There is no re-snapshot, resnapshot-by-owner, rescue, or admin path; config is locked after `executed`. A `FAILED` token has entitlement 0 for everyone; `claimToken(token)` reverts `TokenFailed`; its balance stays in the vault forever (U7). A token that later becomes healthy, or whose balance later changes, does not change anything. Tokens not in the allowlist at finalize are `NONE` and revert `TokenNotSnapshotted`.
- **Atomicity:** one loop, one transaction. A revert anywhere reverts the whole finalize, so there is no partially finalized state. The only token-independent revert is `InsufficientGas`; token behaviour alone can only produce `FAILED`.
- **Event:** `TokenSnapshot(token, status, amount, reason)`.

**Required tests:** A43–A53 (return sizes 0/31/33/64/huge, reverts with huge data, infinite-loop callee, extreme and zero values, no-code token, **gas-limit sweep**, FAILED permanence, preview equals finalize, ETH and other tokens still claimable, lying token probed once).

### R3-5 Atomic clone creation and initialization

**Rationale.** An uninitialized clone can be initialized by anyone, who then owns it. The fix is that no transaction can ever observe a clone between its creation and its initialization.

**Atomicity argument.** Illustrative pseudocode, not compiled:

```
function createVault(Timings calldata t) external returns (address vault) {
    vault = Clones.clone(implementation);                         // CREATE inside this call
    InheritanceVault(vault).initialize(msg.sender, profile, bounds, t); // same call frame, same tx
    isVault[vault] = true;
    vaultsOf[msg.sender].push(vault);
    emit VaultCreated(msg.sender, vault, profile);                 // only after successful init
}
```

An EVM transaction is atomic: both calls run inside one transaction, no other transaction is ordered between them, and if `initialize` reverts the clone creation reverts with it. An attacker who predicts the future clone address cannot call `initialize` there first: no code exists until the `CREATE`. A contract-to-contract call to a code-less address reverts, and a raw transaction to it is a silent no-op; either way nothing is initialized.

**Constraints.**
- `Initializable`'s `initializer` modifier on `initialize` (one-shot); the implementation constructor calls `_disableInitializers()`.
- The factory has **no** function that creates a clone without initializing it in the same function, and no `createVaultFor(owner)`; the owner is always `msg.sender`, never a parameter.
- `initialize` performs no external calls and fully validates its inputs (D17, owner ≠ 0, profile, bounds), then sets `lastCheckIn = block.timestamp`.
- A third party can still clone the implementation and initialize it themselves. Such a vault is not in `isVault`; the legacy registry rejects it and the UI refuses it (D10). This is a registry check, not an on-chain prevention.
- The implementation contains no `selfdestruct` or `delegatecall` (CI check and static-analysis rule).

**Required tests:** A54–A60.

### R3-6 Digital Legacy: recovery-kit key derivation

**Status.** Planned for v1, experimental, not built. A secure key-release architecture does not exist; none of this releases keys to beneficiaries.

**Rationale.** The kit holds the content key and must be protected by a passphrase the owner remembers. A fast KDF lets an attacker who obtains the kit guess passphrases cheaply.

**Constraints.**
- **KDF:** Argon2id v1.3, memory 65,536 KiB (64 MiB), iterations 3, parallelism 1, output 32 bytes, 16-byte random salt from `crypto.getRandomValues`, passphrase NFKC-normalised then UTF-8. Proposed. These meet or exceed commonly published minimums (OWASP's minimum is 19 MiB, 2 iterations, 1 lane; RFC 9106 recommends larger); to be re-checked against current guidance when implemented.
- **Implementation:** a pinned, reviewable WASM Argon2id build (candidate: hash-wasm), verified against the RFC 9106 test vector in CI. WebCrypto has no Argon2.
- **No silent downgrade:** if the WASM module cannot load, the feature is unavailable. There is no PBKDF2 fallback in v1.
- **Kit encryption:** AES-256-GCM, 96-bit random nonce, 128-bit tag. The header (magic, `kitVersion`, KDF id and parameters, salt, `chainId`, vault address) is authenticated as GCM AAD.
- **Kit contents:** a 256-bit master content key, the commitment `sequence` and `manifestHash`, and the manifest CID. The kit is private and never published. Per-document keys come from HKDF-SHA-256 over the master key with the document id, so no (key, nonce) pair repeats.
- **Opening a kit** rejects KDF parameters below the floor (19,456 KiB memory, 2 iterations) so a tampered or downgraded kit is surfaced, and refuses a kit whose `chainId` or vault differs from the vault being viewed.
- **Passphrase policy:** hard minimum 12 characters, plus strength feedback. The UI offers a generated six-word passphrase (about 77 bits). It states that Argon2id cannot rescue a weak passphrase.
- **Key hygiene:** the derived key is imported as a non-extractable `CryptoKey` and the raw bytes are zeroed; nothing is stored in localStorage, sessionStorage, IndexedDB, URLs or logs; nothing is sent to the backend.

**Required tests:** K1–K9 (RFC vector, round trip, wrong passphrase, header tamper, floor on open, chain/vault binding, salt and nonce uniqueness, outbound-traffic and storage canary, no fallback).

### R3-7 Finalization race: exact frontend behaviour

**Rationale.** The owner-versus-finalize race is acknowledged and not removable on-chain (SECURITY §4 row 4). The goal is that no one executes it by accident or with stale information, and that the owner sees it coming.

**Constraints, for whoever calls `finalize()`:**
1. The Finalize control appears only when a fresh on-chain read says CLAIMABLE, using the **latest block timestamp**, not the browser clock. It is re-read at click time.
2. Clicking opens a modal with the heading "This permanently executes the inheritance". It states: the owner loses check-in, cancel and withdrawal forever; allocations and amounts are frozen at the snapshot; it cannot be undone; a pending owner check-in may fail. It shows the vault address, profile, and the `previewSnapshot()` amounts, with any token that would be `FAILED` flagged.
3. The confirm button stays disabled until all three hold: a 3-second countdown has elapsed, the acknowledgment checkbox is ticked ("I understand this permanently ends the owner's ability to check in, cancel or withdraw, and cannot be undone"), and the word `EXECUTE` is typed exactly.
4. On confirm the UI re-reads the stage and runs a `staticCall` simulation. If the stage changed or the simulation reverts, it aborts with the reason and **no wallet prompt appears**.
5. There is no combined finalize-and-claim action. Claim controls appear only after the finalize transaction is mined and `executed` reads true.
6. The backend relayer's selector allowlist excludes `finalize()`; only a person finalizes.

**Constraints, for the owner:** in FINAL_CHALLENGE and CLAIMABLE a persistent banner shows the absolute deadline in UTC, a countdown from block time, and a primary **Check in / Cancel inheritance** action. Any suggested priority fee for recovery transactions is user-configurable, has a user-visible maximum, and is explained as a request for faster inclusion; the UI never claims it guarantees ordering. The backend reminds at quorum, midpoint and final quarter of the challenge (demo-scaled). After a finalize is mined, recovery is disabled and the UI says the vault is executed and irreversible; if a recovery was pending, it says it came too late.

**Residual risk:** a delayed or censored owner transaction can still lose the race (U6).

**Required tests:** F1–F9, B1.

### R3-8 Legacy commitment binding

**Rationale.** A bare hash of a manifest can be replayed on another vault, chain or registry, and gives no ordering. Binding removes ambiguity.

**Constraints.**
- The registry computes the commitment itself, so it cannot be omitted or forged:
  `commitment = keccak256(abi.encode(TYPEHASH, version, block.chainid, address(this), vault, owner, sequence, manifestHash))`, where `TYPEHASH = keccak256("DeadMansWalletLegacyCommitment(uint16 version,uint256 chainId,address registry,address vault,address owner,uint256 sequence,bytes32 manifestHash)")` and `version = 1`.
- Fixed-size types and `abi.encode` only, never `abi.encodePacked`, so no encoding ambiguity.
- `manifestHash` is the keccak-256 of the exact ciphertext bytes (nonce and tag included) of the encrypted manifest. It is never emitted or stored, only the bound commitment.
- `commit(vault, manifestHash)` requires: `msg.sender == vault.owner()`, `factory.isVault(vault)` (the registry is constructed with its factory), `!vault.executed()`, and `manifestHash != 0`. `sequence` is a per-vault counter that increases by exactly one.
- State: `commitments[vault][sequence]` and `latestSequence[vault]`; no array iteration on-chain. Event `LegacyCommitted(vault, owner, sequence, version, commitment)` carries no manifest hash and no CID.
- `computeCommitment(...)` and `verify(vault, sequence, version, manifestHash)` views let anyone recompute off-chain. A TypeScript implementation and a fixed golden test vector live in the repo.
- A commitment proves only that this vault's owner committed this ciphertext at this sequence under this domain. It proves nothing about content authenticity, confidentiality or availability.

**Required tests:** A61–A68.

## 10. Roadmap, Phase 2 exit criteria and approvals

1. **Architecture:** this revision. Exit: you confirm or amend the approvals below.
2. **Contracts.** Exit: unit, security, adversarial (SECURITY §11), fuzz and invariant tests executed with recorded output; static analysis run; finalize gas with 8 hostile tokens measured; gas-sweep test (A48) passing on real execution.
3. **Frontend** (including R3-7 flow and F tests), 4. **Backend**, 5. **Integration**, 6. **Audit pass**: as before. Digital Legacy (R3-6, R3-8 off-chain parts) is built last and only after the core flow works.

**Approvals:** none pending. Every item previously listed (R3-1 to R3-7, D13, D14, the timing floors, `MAX_TOKENS = 8`, stranding `FAILED` tokens) is approved, with the amendments in §0.1.
