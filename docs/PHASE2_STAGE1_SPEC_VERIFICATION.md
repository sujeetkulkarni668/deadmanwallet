# DeadMan's Wallet — Phase 2, Stage 1: Specification Verification

> **Status: analysis only. No Solidity has been written. Nothing has been compiled, tested or audited.** This document is the Stage 1 deliverable. Stage 2 does not start until you review it and answer the approvals in §7.1.

## 0. Scope and sources

- **Read in full:** `ARCHITECTURE.md` revision 3 (324 lines) and `SECURITY.md` revision 2 (314 lines) from the project folder. No separate upload was found in this conversation; these are the files I produced earlier. If you edited your own copies, upload them and I will re-verify.
- **Counted:** 68 on-chain test IDs (A1–A68) in SECURITY §11.1. The off-chain tests (F1–F9, B1, K1–K9) are outside Phase 2.
- **Your Phase 2 instructions** refine three approved decisions (uint256 snapshots, measured gas cap, fee wording). Where they conflict with the documents, the conflict is listed in §7, not silently resolved.
- **Tool facts** in §8 come from web searches made today. They are not verified on your machine; confirm with the commands given.

## 1. Understanding of the final architecture

1. **Vaults** are EIP-1167 clones of one `InheritanceVault` implementation. No proxy admin, no upgrades, no owner transfer, no pause or emergency admin, no hidden withdrawal path.
2. **Two factories**, `ProductionVaultFactory` and `DemoVaultFactory`, share `VaultFactoryBase`. Timing floors are compile-time constants. The demo factory's constructor reverts unless the chain id is 31337 or 11155111. Each factory is built with an immutable curated token list. Each vault stores its profile and bounds.
3. **Atomic creation:** `createVault` clones, initializes and registers the vault in one transaction. The owner is always `msg.sender`.
4. **The lifecycle is derived, not pushed.** `stage()` is computed from `lastCheckIn`, the timings, `quorumReachedAt` and `executed`. No keeper is needed. `advance()` is permissionless and only emits an event.
5. **One recovery primitive.** `checkIn()` resets `lastCheckIn`, clears `quorumReachedAt` and increments `reviewRound`. `cancelInheritance()` is the same reset from GUARDIAN_REVIEW onward. `setTimings` also resets `lastCheckIn`. Recovery is impossible once `executed`.
6. **Guardians** can only call `approve(expectedRound)`. Votes are bound to a review round. Guardians and beneficiaries are mutually exclusive, the owner is neither, and guardian count must be at least threshold + 1 with threshold ≥ 2.
7. **Beneficiaries:** atomic list replacement, at most 10, basis points sum to exactly 10,000, no zero address, no duplicates, no owner.
8. **Assets:** ETH and up to 8 curated ERC-20 tokens per vault. `finalize()` snapshots ETH and every allowlisted token atomically with a strict gas-capped `staticcall` probe. Token failures become a permanent `FAILED` status and never block finalization. Too little caller gas reverts the whole finalization.
9. **Claims** are pull-based from stored snapshots, one claim per beneficiary per asset, with `claimETHTo` and `claimTokenTo` restricted to the beneficiary as caller.
10. **LegacyManager** is a per-factory registry of bound commitments only: no CIDs, keys, release flag or beneficiary links.
11. **Deliberately absent from the contracts:** key release for Digital Legacy, NFT support, any guardian authority over assets, any backend role, any owner recovery by guardians.
12. **Correctness targets** are invariants I1–I8 in SECURITY §4.1, enforced by invariant tests.

## 2. Contract dependency map

```
                  ┌─────────────────────────────────┐
                  │ VaultFactoryBase (abstract)     │  uses: Clones, TimingLib, VaultTypes
                  └───────▲─────────────────▲───────┘
        ProductionVaultFactory         DemoVaultFactory
        floors 30d/3d/14d/7d           floors 5m/1m/2m/2m, chain gate 31337 | 11155111
                  │   constructor: new InheritanceVault()  (locked implementation)
                  ▼
        InheritanceVault (implementation) ◄── EIP-1167 clones, created by createVault()
          is GuardianModule (abstract), Initializable, ReentrancyGuard
          uses TimingLib, TokenProbeLib, SafeERC20, Math.mulDiv
          calls out to: ERC-20 tokens, recipients, factory.isSupportedToken (at addToken)

        LegacyManager (one per factory)
          calls: factory.isVault, vault.owner, vault.executed
```

| Contract / library | Inherits or uses | Calls out to | Called by | Deployed by |
|---|---|---|---|---|
| `VaultTypes.sol` (enums, structs) | none | none | all | n/a |
| `TimingLib` | `VaultTypes` | none | factory, vault | linked internally |
| `TokenProbeLib` | `VaultTypes` | token `balanceOf` via `staticcall` | vault | linked internally |
| `GuardianModule` (abstract) | `VaultTypes` | none | vault only | n/a |
| `InheritanceVault` | `GuardianModule`, `Initializable`, `ReentrancyGuard` | tokens, recipients, `factory.isSupportedToken` | owner, guardians, beneficiaries, anyone | factory constructor (implementation); factory `createVault` (clones) |
| `VaultFactoryBase` | `Clones`, `TimingLib` | `InheritanceVault.initialize` | users, `LegacyManager`, vaults | deployer |
| `ProductionVaultFactory`, `DemoVaultFactory` | `VaultFactoryBase` | same | same | deployer |
| `LegacyManager` | `VaultTypes` | `factory.isVault`, `vault.owner`, `vault.executed` | vault owners | deployer, after the factory |

**Interfaces needed:** `IVaultFactory` (`isVault`, `isSupportedToken`, `implementation`, `securityProfile`), `IInheritanceVault` (`owner`, `executed`, `stage`, `initialize`). All other external interfaces come from OpenZeppelin (`IERC20`).

**Trust edges:** the vault trusts its creating factory only for the boolean `isSupportedToken`, read when a token is added. A third-party factory that lies is outside the model and is handled by registry checks in the registry and UI (D10).

## 3. Function and permission matrix

Legend: **owner** = vault owner; **G** = member of the guardian set; **B** = beneficiary with bps > 0; **any** = anyone. "Stage" means the derived stage at execution time.

### 3.1 InheritanceVault (writes)

| Function | Caller | Allowed stages | Key checks and effects |
|---|---|---|---|
| `initialize(owner, profile, bounds, timings)` | `initializer`, one-shot; factory in the same tx | n/a | `TimingLib.validate`; `owner != 0`; profile set; stores `factory = msg.sender`; `lastCheckIn = now` |
| `checkIn()` | owner | all except EXECUTED | `lastCheckIn = now`, `quorumReachedAt = 0`, `reviewRound++`, recorded stage reset |
| `cancelInheritance()` | owner | GUARDIAN_REVIEW, FINAL_CHALLENGE, CLAIMABLE | same reset, own event |
| `setTimings(timings)` | owner | ACTIVE, WARNING | validate full set atomically; `lastCheckIn = now` |
| `setBeneficiaries(addrs, bps)` | owner | ACTIVE, WARNING | length 0..10; each bps ≥ 1; sum 10,000 (or empty); no zero, duplicate, owner or guardian |
| `setGuardians(addrs, threshold)` (see G1) | owner | ACTIVE, WARNING | empty, or 3..7 members with `2 ≤ threshold ≤ count − 1`; no zero, duplicate, owner or beneficiary; `reviewRound++` |
| `addToken(token)` / `removeToken(token)` | owner | ACTIVE, WARNING | token in factory list; has code; probe succeeds; at most 8 |
| `receive()` | any | all except EXECUTED | emits `Deposited`; reverts when executed |
| `depositToken(token, amount)` | any | all except EXECUTED | token allowlisted; `SafeERC20`; received delta must equal `amount` |
| `withdrawETH(amount)` | owner | all except EXECUTED | `nonReentrant`; pays the owner only |
| `withdrawToken(token, amount)` | owner | all except EXECUTED | `nonReentrant`; any token, not only allowlisted; pays the owner only |
| `approve(expectedRound)` | G | GUARDIAN_REVIEW | `expectedRound == reviewRound`; guardian config valid; one vote per round; at quorum sets `quorumReachedAt = now` |
| `advance()` | any | all | emits `StageAdvanced` only if the derived stage differs from the recorded one |
| `finalize()` | any | CLAIMABLE | `nonReentrant`; sets `executed` first; ETH and token snapshots; `InsufficientGas` guard; needs valid beneficiaries |
| `claimETH()` / `claimETHTo(recipient)` | B | EXECUTED | `nonReentrant`; flag before transfer; recipient not zero or vault; amount > 0 |
| `claimToken(token)` / `claimTokenTo(token, recipient)` | B | EXECUTED | as above; token status must be SNAPSHOTTED |

**Views:** `owner`, `factory`, `securityProfile`, `stage`, `deadline`, `timings`, `bounds`, `lastCheckIn`, `quorumReachedAt`, `reviewRound`, `executed`, `beneficiaries`, `bpsOf`, `guardians`, `threshold`, `isGuardian`, `approvalCount`, `hasApproved`, `tokenList`, `tokenInfo`, `previewSnapshot`, `entitlement(asset, beneficiary)`, `hasClaimed(asset, beneficiary)`.

**There is no function** that lets a guardian, the factory, the registry or any third party move vault assets, change ownership, pause the vault or alter a snapshot.

### 3.2 Factories and registry

| Contract | Function | Caller | Notes |
|---|---|---|---|
| Factory | `constructor(tokens)` | deployer | token list: non-zero, unique, has code, size-capped (G12); `new InheritanceVault()`; demo factory chain gate |
| Factory | `createVault(timings)` | any | owner is `msg.sender`; clone, `initialize`, `isVault`, event, all in one call |
| Factory | `isVault`, `vaultsOf`, `isSupportedToken`, `supportedTokens`, `implementation`, `securityProfile`, `bounds` | views | |
| LegacyManager | `constructor(factory)` | deployer | |
| LegacyManager | `commit(vault, manifestHash)` | vault owner | `isVault`, not executed, hash ≠ 0, sequence + 1 |
| LegacyManager | `computeCommitment`, `verify`, `latestSequence`, `commitments` | views | |

## 4. Lifecycle-to-function mapping

`✓` = allowed, `—` = reverts.

| Function | ACTIVE | WARNING | GRACE | REVIEW | CHALLENGE | CLAIMABLE | EXECUTED |
|---|---|---|---|---|---|---|---|
| `checkIn` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `cancelInheritance` | — | — | — | ✓ | ✓ | ✓ | — |
| `setTimings`, `setBeneficiaries`, `setGuardians`, `addToken`, `removeToken` | ✓ | ✓ | — | — | — | — | — |
| `receive`, `depositToken` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `withdrawETH`, `withdrawToken` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `approve` | — | — | — | ✓ | — | — | — |
| `advance` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (no-op) |
| `finalize` | — | — | — | — | — | ✓ | — |
| `claimETH`, `claimETHTo`, `claimToken`, `claimTokenTo` | — | — | — | — | — | — | ✓ |
| `LegacyManager.commit` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |

**Stage derivation (specification for `stage()`):** if `executed` then EXECUTED. Else if `quorumReachedAt != 0` then CLAIMABLE when `now ≥ quorumReachedAt + challengePeriod`, otherwise FINAL_CHALLENGE. Else let `deadline = lastCheckIn + checkInInterval`: ACTIVE if `now + warningWindow < deadline`; WARNING if `now < deadline`; GRACE_PERIOD if `now < deadline + gracePeriod`; otherwise GUARDIAN_REVIEW. All comparisons are half-open and additive (no timestamp subtraction).

**Note on an empty or invalid guardian set:** the vault still derives GUARDIAN_REVIEW after the grace period, but `approve` reverts, so it can never reach CLAIMABLE. The owner can still recover. This is safe by construction.

## 5. Storage variable plan

Packing is indicative. The final layout is checked at Stage 4 using the compiler's storage-layout output.

### 5.1 InheritanceVault (clone storage)

| Variable | Type | Purpose | Written by | Reset on recovery |
|---|---|---|---|---|
| `owner` | `address` | fixed owner, never changes | `initialize` | no |
| `securityProfile` | `SecurityProfile` | `UNSET=0, PRODUCTION, DEMO` | `initialize` | no |
| `executed` | `bool` | point of no return | `finalize` | n/a |
| `recordedStage` | `Stage` | last stage logged | any sync point | yes (ACTIVE) |
| `factory` | `address` | creating factory | `initialize` | no |
| `lastCheckIn` | `uint64` | liveness timestamp | `initialize`, recovery, `setTimings` | yes |
| `timings` | `Timings` (4 × `uint64`) | interval, warning, grace, challenge | `initialize`, `setTimings` | no |
| `bounds` | `Bounds` (4 × `uint64`) | profile floors for this vault | `initialize` | no |
| `quorumReachedAt` | `uint64` | 0 or quorum time | `approve` | yes (0) |
| `reviewRound` | `uint64` | vote namespace | recovery, `setGuardians` | increments |
| `threshold` | `uint8` | quorum size | `setGuardians` | no |
| `_beneficiaries` | `address[]` | max 10 | `setBeneficiaries` | no |
| `bpsOf` | `mapping(address => uint16)` | allocation | `setBeneficiaries` | no |
| `_guardians` | `address[]` | max 7 | `setGuardians` | no |
| `isGuardian` | `mapping(address => bool)` | membership | `setGuardians` | no |
| `approvalCount` | `mapping(uint64 => uint8)` | votes per round | `approve` | new round key |
| `hasApproved` | `mapping(uint64 => mapping(address => bool))` | duplicate-vote guard | `approve` | new round key |
| `_tokenList` | `address[]` | allowlist, max 8 | `addToken`, `removeToken` | no |
| `tokenInfo` | `mapping(address => TokenInfo)` | `allowlisted`, `status` (`NONE=0, SNAPSHOTTED, FAILED`), `snapshot` (`uint256`), `claimedTotal` (`uint256`) | `addToken`, `removeToken`, `finalize`, claims | no |
| `ethSnapshot`, `ethClaimedTotal` | `uint256` | ETH accounting | `finalize`, claims | no |
| `ethClaimed` | `mapping(address => bool)` | one ETH claim per beneficiary | claims | no |
| `tokenClaimed` | `mapping(address => mapping(address => bool))` | one claim per token per beneficiary | claims | no |

**Clone rules:** no `immutable` in the vault (an immutable would be shared by every clone); only compile-time constants. `Initializable` and the reentrancy guard keep their own state in the clone's storage.

**Constants:** `MAX_BENEFICIARIES = 10`, `MAX_GUARDIANS = 7`, `MAX_TOKENS = 8`, `TOTAL_BPS = 10_000`, `MAX_DURATION = 3650 days` (in `TimingLib`), `BALANCE_GAS_CAP` and `PROBE_GAS_MARGIN` (in `TokenProbeLib`, provisional, see G3).

### 5.2 Factory and registry

| Contract | Variable | Type | Notes |
|---|---|---|---|
| Factory | `implementation` | `address immutable` | deployed and locked in the constructor |
| Factory | `isVault` | `mapping(address => bool)` | set after successful `initialize` |
| Factory | `_vaultsOf` | `mapping(address => address[])` | per owner |
| Factory | `_supported`, `_supportedList` | mapping and array | immutable after construction; no mutator |
| Factory | profile and bounds | `pure` functions in the derived contract | compile-time constants |
| LegacyManager | `factory` | `address immutable` | |
| LegacyManager | `latestSequence` | `mapping(address => uint256)` | per vault |
| LegacyManager | `commitments` | `mapping(address => mapping(uint256 => bytes32))` | only the bound commitment is stored |
| LegacyManager | `VERSION = 1`, `TYPEHASH` | constants | as in R3-8 |

## 6. Mapping of the 68 on-chain test IDs

**Layers:** **S** = Solidity test (Hardhat 3 runner, Foundry-style), **F** = Solidity fuzz, **I** = Solidity invariant, **T** = TypeScript (Mocha + ethers). **Why two layers:** transaction ordering inside one block, gas sweeps, predicted-address and bytecode scans need real mining control and are hard or impossible in Solidity tests.

| Test IDs | Primary contract | Layer | File (planned) | Support needed |
|---|---|---|---|---|
| A1, A2, A3 | InheritanceVault | S | `TokenAccounting.t.sol` | `MockERC20`; A2 uses `vm.deal` instead of `selfdestruct` (G17) |
| A4, A5, A6, A7, A8, A21 | GuardianModule via vault | S | `Guardians.t.sol` | none |
| A9, A18, A19, A22 | InheritanceVault | T | `ordering.test.ts` | auto-mining off, two signers, explicit priority fees to fix order |
| A10, A11 | InheritanceVault | S | `Claims.t.sol` | `ReentrantBeneficiary` |
| A12, A13, A14 | InheritanceVault | S | `TokenAccounting.t.sol` | `HostileTransferToken`, `ReentrantToken`, `BlacklistToken` |
| A15 | InheritanceVault | S | `TokenAccounting.t.sol` | 9 mock tokens |
| A16 | DemoVaultFactory | S | `Factory.t.sol` | `vm.chainId`; fallback T with a chain-id-1 network (G18) |
| A17 | InheritanceVault (I1–I8) | I | `invariant/VaultInvariants.t.sol` | handler contract, mocks |
| A20 | InheritanceVault | S | `Lifecycle.t.sol` | none |
| A23 | InheritanceVault + GuardianModule | S | `Beneficiaries.t.sol` | none |
| A24, A25, A26, A27, A28, A29 | TimingLib, vault, factories | S | `Timing.t.sol` | `vm.warp` |
| A30 | TimingLib, vault | F | `Timing.fuzz.t.sol` | none |
| A31 | TimingLib, vault | S + T | `Timing.t.sol`, `static.test.ts` | T part greps timing code for `unchecked` |
| A32, A36 | Factory (curated list) + vault | S | `CuratedTokens.t.sol` | `RebasingMockToken`, `FeeOnTransferToken` |
| A33, A34, A35 | InheritanceVault | S | `CuratedTokens.t.sol` | test-only factory whose list includes the rebasing mock |
| A37, A38, A39, A40, A41 | InheritanceVault | S | `Claims.t.sol` | `RejectingReceiver`, `BlacklistToken`, `ReentrantBeneficiary` |
| A42 | InheritanceVault | F | `Claims.fuzz.t.sol` | none |
| A43, A44, A45, A46, A47 | TokenProbeLib via `finalize` | S | `Probe.t.sol` | `ProbeToken` with selectable behaviours; `vm.etch` for the no-code case |
| A48 | TokenProbeLib + vault | T | `gas-sweep.test.ts` | snapshot/restore per gas limit |
| A49, A50, A51, A52, A53 | InheritanceVault | S | `Probe.t.sol` | `ProbeToken` |
| A54, A55, A56, A58, A59 | Factory + vault | S | `Factory.t.sol` | `AttackerCloner`, `MaliciousOwner` |
| A57 | VaultFactoryBase | T | `factory-init.test.ts` | predicted address from the factory nonce; raw transaction to a code-less address |
| A60 | InheritanceVault bytecode | T | `static.test.ts` | opcode walker for `SELFDESTRUCT` and `DELEGATECALL` (G17) |
| A61 | LegacyManager | S + T | `Legacy.t.sol`, `legacy-vectors.test.ts` | harness; shared golden-vector JSON |
| A62 | LegacyManager | F | `Legacy.fuzz.t.sol` | harness |
| A63, A64, A65, A66, A67, A68 | LegacyManager | S | `Legacy.t.sol` | harness taking an explicit chain id (A64) |

**Count check:** A1–A68 appear exactly once in the first column groups above (68 IDs).

**Test-only support contracts** (never deployed, never imported by production code): `MockERC20`, `RebasingMockToken`, `FeeOnTransferToken`, `ProbeToken`, `HostileTransferToken`, `ReentrantToken`, `BlacklistToken`, `ReentrantBeneficiary`, `RejectingReceiver`, `AttackerCloner`, `MaliciousOwner`, `LegacyCommitmentHarness`.

**Not applicable:** the original master prompt's "paused or emergency recovery behaviour where implemented" is not implemented by design (no pause, no admin), so there is nothing to test.

## 7. Contradictions, gaps and blockers

### 7.1 Needs your approval before Stage 2 or 3

| ID | Issue | Source | Impact | Proposed correction |
|---|---|---|---|---|
| X1 | **uint128 limit conflicts with your instruction.** The documents mark any probe word above `uint128.max` as `FAILED`. You require uint256 snapshots and no uint128 limit without a compelling reason. | ARCHITECTURE R3-4; SECURITY §5.2 and A46 | A token reporting a huge balance would be marked `FAILED` by a rule you did not approve | Accept any 32-byte word as `SNAPSHOTTED(uint256)`. I find no compelling reason for the limit: `Math.mulDiv(snapshot, bps, 10000)` cannot overflow and the result never exceeds the snapshot. A lying token's claims then revert on insufficient balance, isolated to that token. Amend R3-4, SECURITY §5.2 and A46 (`type(uint256).max` becomes a valid snapshot; `FAILED` reasons drop OUT_OF_RANGE). |
| X2 | **Gas cap versus measure-first.** The documents fix a 100,000 cap and a margin "to be calibrated". You want the cap used only after measuring. | R3-4; A48, A52 | A cap set too low permanently strands an honest token; I cannot measure here | See G3: provisional constants, a measurement script, and Phase 2 cannot complete until you have run it and we have fixed the values from real output. |
| G1 | **Guardian mutation API versus D14.** The documents name `addGuardian`, `removeGuardian` and a threshold, yet D14 (count ≥ threshold + 1) cannot hold after every individual call (the first guardian added gives count 1). | D13, D14, A21 | Either transient invalid states or an unspecified enforcement point | Replace them with one atomic `setGuardians(address[] guardians, uint8 threshold)` that accepts either an empty set or a valid one, mirroring `setBeneficiaries`. Add invariant I9: the guardian set is empty or satisfies D14 in every reachable state. A21 then tests removal via `setGuardians`. Alternative: keep separate functions and enforce D14 only inside `approve` and `finalize`. |
| G2 | **EVM target unspecified.** Newer compiler versions changed the default EVM version (to prague, then osaka). The production factory is meant to work on any chain. | R3-1 §6 "Chains: any" | Default drift could emit opcodes a target chain lacks | Pin `evmVersion = "cancun"` explicitly in the Hardhat config. Document that chains without Cancun support are out of scope. |
| G3 | **Gas-cap calibration workflow.** | R3-4, A48, A52, your §3 | See X2 | In Stage 3 the constants carry a `PROVISIONAL` comment and live only in `TokenProbeLib`. Stage 5 adds a measurement script and A48/A52 output from your machine. We then record the measured honest-token gas, choose a documented safety factor together, and replace the provisional values. |
| G4 | **Who deploys the implementation, and size limits.** Unspecified. The vault may exceed the 24,576-byte runtime limit, and a factory that embeds the vault's creation code could exceed the initcode limit. | R3-5, D1 | A late discovery would force a design change | Proposal: the factory constructor deploys `new InheritanceVault()` (locked at birth, bound to the factory). A size check script runs after every compile, using artifacts and no extra dependency. If the vault is too large we stop and discuss before changing the design. |
| G5 | **Test runner (D11).** | D11 | Decides the test architecture | Resolved: Hardhat 3 supports Foundry-style Solidity tests including fuzz and invariant tests, so Foundry is not needed. Use Hardhat 3 for both layers: Solidity tests for unit, fuzz and invariant tests, and TypeScript for ordering, gas sweeps and bytecode scans. |

### 7.2 Implementation decisions I will take unless you object

| ID | Decision | Reason |
|---|---|---|
| G6 | Enum zero values are invalid: `SecurityProfile { UNSET, PRODUCTION, DEMO }`, `TokenStatus { NONE, SNAPSHOTTED, FAILED }` | An uninitialized or implementation contract must never read as PRODUCTION |
| G7 | Every beneficiary needs bps ≥ 1. An empty list is allowed (it clears) | A zero-bps entry is meaningless and could hide mistakes |
| G8 | A claim whose computed amount is 0 reverts `NothingToClaim` and leaves the flag unset | Avoids burning a claim on rounding dust |
| G9 | `depositToken` is open to any caller for allowlisted tokens, the received delta must equal `amount` exactly, and there is no separate `depositETH` (`receive()` is the deposit path) | Smaller surface; the delta check catches only transfer-time fees (SECURITY §5.1) |
| G10 | `withdrawETH` and `withdrawToken` pay only the owner, never an arbitrary address | Keeps withdrawals unambiguous and auditable |
| G11 | `advance()` returns the stage and emits a single `StageAdvanced(from, to)` only when it differs from the recorded stage; state-changing functions also sync the recorded stage | Auditable transitions without gas-wasting reverts |
| G12 | Factory token list: non-zero, unique, has code, at most 32 entries, may be empty | The documents give no bound; 32 is a sanity limit for the constructor |
| G14 | Use plain OpenZeppelin `ReentrancyGuard`. Its entered-check treats a zero-initialized clone as not entered, so it should work in clones. A11 and A13 test it empirically; if they fail I replace it with a small internal guard and tell you | I cannot read the pinned OZ source from here |
| G15 | No `immutable` in the vault; constants only | Immutables are shared by all clones |
| G16 | Event and error catalogue defined in Stage 3 and listed in the manifest: `VaultCreated`, `CheckedIn`, `InheritanceCancelled`, `TimingsSet`, `BeneficiariesSet`, `GuardiansSet`, `TokenAdded`, `TokenRemoved`, `Deposited`, `Withdrawn`, `GuardianApproved`, `QuorumReached`, `StageAdvanced`, `Finalized`, `TokenSnapshot`, `Claimed`, `LegacyCommitted` | The UI's history page depends on complete events |
| G17 | A2 uses `vm.deal` (no deprecated `SELFDESTRUCT` warning); A60 scans bytecode with a small TypeScript opcode walker that skips PUSH data | No suppressed warnings; no extra dependency |
| G18 | A16 and A64 use `vm.chainId` or a harness with an explicit chain id. If the pinned Hardhat does not support the cheatcode, fall back to a second network configuration with chain id 1 | Confirmed by running, not assumed |
| G19 | OpenZeppelin dependencies come from `@openzeppelin/contracts` only (see §8) | Fewer dependencies |

### 7.3 Documentation corrections (no behaviour change)

| ID | Correction |
|---|---|
| X3 | **Fee wording** (R3-7, SECURITY §10, F6): replace "default 2× the suggested fee" with a suggested priority fee that is user-configurable, shows a user-visible maximum, and never claims that a higher fee guarantees ordering. Frontend only; does not affect Phase 2. |
| G13 | R3-5 says a high-level call to a code-less address reverts. That holds for contract-to-contract calls. A raw transaction to a code-less address is a silent no-op. The conclusion (no effect on the later vault) is unchanged and A57 still applies. |
| G20 | ARCHITECTURE §3 says `contracts-upgradeable` is needed "for `Initializable` only". Per the OpenZeppelin changelog, `Initializable` is available directly from `@openzeppelin/contracts` in recent 5.x. Remove the second package. |
| G21 | ARCHITECTURE R3-8 says the registry requires the vault "is not executed". Specify it as `!vault.executed()`. |

### 7.4 Residual risks that are not blockers

- **Contract size** is unknown until the first compile (G4).
- **The gas-cap value** is unsafe if mis-set, which is why measurement is a completion gate.
- **`FAILED` tokens, stranded surplus and curation errors** remain as documented in SECURITY §12.
- **OpenZeppelin API details** (guard behaviour in clones, import paths) cannot be inspected from here; compile errors will be diagnosed in Stage 5.

## 8. Manual development environment requirements

**Verified by web search today (confirm locally):**

- Hardhat 3 supports unit, fuzz and invariant tests written in Solidity with Foundry-style cheatcodes (`vm.warp`, `vm.deal`, `vm.etch`, `vm.expectRevert`, and others), alongside TypeScript tests.
- Hardhat 3 requires Node.js v22.10.0 or later and is ESM-first.
- The recommended TypeScript test setup is `@nomicfoundation/hardhat-toolbox-mocha-ethers` (Mocha and ethers).
- `forge-std` is installed from GitHub through the package manager, pinned to a tag.
- Solidity release posts show 0.8.36 (July 9, 2026) as the latest, and newer compilers changed the default EVM version, so the config must set `evmVersion` explicitly.
- OpenZeppelin Contracts shows v5.7.0 as the latest release, and its changelog says `Initializable` is no longer transpiled into the upgradeable package.

**Not verified:** exact current patch versions on your machine, whether `vm.chainId` works in your pinned Hardhat, and the behaviour of specific OpenZeppelin files.

| Requirement | Detail |
|---|---|
| Operating system | macOS, Linux, or Windows with WSL2 |
| Node.js | v22.10.0 or later; v22 LTS recommended |
| npm | 10 or later (ships with Node 22); lockfile `package-lock.json` committed; installs with `--save-exact`; `npm ci` for clean installs |
| Git | required, because `forge-std` installs from GitHub |
| Network | needed for npm, GitHub, and the first compile (the compiler binary is downloaded) |
| Planned dependencies | `hardhat`, `@nomicfoundation/hardhat-toolbox-mocha-ethers`, `typescript`, `@openzeppelin/contracts`, `forge-std` (from GitHub, pinned) |
| Compiler | Solidity 0.8.x, one exact version. Candidates 0.8.34 to 0.8.36; before pinning, check the compiler's published known-bugs list. Final pin chosen in Stage 2 |
| Optional | Python 3 and Slither for static analysis (Stage 6/7); an editor with Solidity support |
| Not needed | private keys, an RPC URL or a funded wallet for Phases 2's local work. Sepolia comes later, and no key ever goes in the repository |
| Not used | Claude Code, any terminal agent |

**Check your machine before Stage 2** (copy the output back to me):

```
node --version
npm --version
git --version
```

## 9. Stage plan and file manifest

| Stage | Output | Status |
|---|---|---|
| 1 | This document | **Delivered, awaiting your review** |
| 2 | `package.json`, `hardhat.config.ts`, `tsconfig.json`, `.gitignore`, `.env.example`, folder structure, install commands, size-check script | Pending |
| 3 | One contract at a time: `VaultTypes`, `TimingLib`, `TokenProbeLib`, `GuardianModule`, `InheritanceVault`, `VaultFactoryBase`, `ProductionVaultFactory`, `DemoVaultFactory`, `LegacyManager`, with their tests and the support contracts | Pending |
| 4 | Integration review (inheritance, storage layout, clone initialization, events, errors, size) | Pending |
| 5 | Complete test suite and commands; your real output drives fixes; gas calibration | Pending |
| 6 | Security checklist: requirement, location, test ID, actual result, remaining risk | Pending |
| 7 | Phase 2 completion, only with compile success, executed tests, recorded output, static analysis where available, and documented findings | Pending |

I will update ARCHITECTURE.md and SECURITY.md for every approved change (X1, X3, G1, G2, G13, G20, G21 and any you amend) before Stage 3 begins, and I will keep this manifest current.
