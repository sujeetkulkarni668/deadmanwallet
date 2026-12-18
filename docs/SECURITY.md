# DeadMan's Wallet — Security and Threat Model (design stage, revision 2.1)

> **Status: design review only. Nothing has been compiled, tested or audited.** The contracts do not exist yet. This is a testnet portfolio project, **not production-ready, and no professional audit has been performed.** Statements describe what the design is intended to guarantee and what tests must demonstrate. Design decisions and specifications are in [ARCHITECTURE.md](./ARCHITECTURE.md).

**Corrections since revision 1.** (1) Revision 1 said a balance-delta check rejects rebasing tokens. That was wrong; see §5. (2) The gas-capped balance probe could be defeated by a caller who underfunds `finalize()`, causing honest tokens to be marked `FAILED`; see §5.2.

**Amendments in revision 2.1.** (1) Probe words are full `uint256`; there is no `uint128` limit (A46 changed). (2) Guardians are managed only by atomic `setGuardians`; new invariant I9 (the guardian set is empty or satisfies D14). (3) `BALANCE_GAS_CAP` and `PROBE_GAS_MARGIN` are provisional until measured. (4) Any suggested priority fee is configurable with a user-visible maximum and is never claimed to guarantee ordering. (5) The EVM target is pinned to `cancun`. (6) Hardhat 3 is the only test framework.

## 1. What this protocol does and does not claim

- It checks that **configured inactivity, guardian and challenge conditions were met**. It does **not** prove, and cannot prove, that a person is dead or legally incapacitated.
- It is not a legal will and has no legal standing.
- Guardians verify *inactivity*. They cannot verify that the owner is alive, cannot restore owner access and cannot move assets.

## 2. Trust model

| Party | Trusted to | Not trusted to |
|---|---|---|
| Owner key | Full control until `executed` | Nothing else |
| Guardians (≥ threshold, collectively) | Start the process by quorum | Move assets, change config, act alone |
| Beneficiaries | Nothing | Anything before CLAIMABLE; they may only `finalize()` and claim once all conditions hold |
| Backend | Best-effort notifications | Eligibility, custody, finalizing, any fund movement. No admin withdrawal path |
| Each curated token | Behaving correctly **for its own funds** | Affecting ETH or other tokens (isolation by design) |
| Token curators (deployers) | Excluding rebasing and exotic tokens | Being infallible (U13) |
| Validators | Timestamps within seconds | Day-scale accuracy is not needed |
| IPFS / pinning | Availability of ciphertext | Confidentiality |

## 3. Threat register (the 12 required threats)

"Mitigated" means the design includes a control that tests must demonstrate. "Unsolved" means no control exists.

| # | Threat | Mitigated by | Residual / unsolved |
|---|---|---|---|
| 1 | **Owner account compromise** | None at protocol level. A Safe or hardware wallet as owner address is an off-chain mitigation. | **Unsolved.** Total loss. |
| 2 | **Guardian collusion** | Quorum ≥ 2, count ≥ threshold + 1, guardians cannot move funds, cannot be beneficiaries, final challenge, owner recovery until `executed`. | Colluding guardians **can** start the process against an owner who is alive but unable to act. Sybil identities are undetectable on-chain (§6). |
| 3 | **Accidental inactivity** | Three independent windows with floors; `0 < warning < interval`; positive grace and challenge; warnings; owner recovery through CLAIMABLE; guardian quorum. | An owner unreachable for the whole timeline loses control by design. |
| 4 | **Lost owner wallet access** | **None.** See §3.1. | **Unsolved.** |
| 5 | **Malicious beneficiaries** | Pull claims isolate a hostile recipient; one claim per asset; reentrancy guard; nothing before CLAIMABLE; `...To` claims need the beneficiary as caller (§7). | A beneficiary may finalize the instant the challenge ends (accepted, §4 row 4). |
| 6 | **Malicious automation service** | No vault authority; relayer limited to `advance()` and never `finalize()`; contract is source of truth. | Warnings can be withheld; the owner may miss a deadline. |
| 7 | **Reentrancy** | Checks-effects-interactions, `nonReentrant` on every value-moving function, claim flag before transfer, per-asset claims. | To be confirmed by hostile-contract tests (§11). |
| 8 | **Front-running** | `approve`, `finalize` and claims have no price component; claims read a fixed snapshot; votes carry `expectedRound`. | A beneficiary can front-run an owner's pending check-in with `finalize()` only after the challenge ended (row 4). |
| 9 | **Integer precision / allocation / timing errors** | Basis points sum to exactly 10,000; `Math.mulDiv`; bounded `uint64` durations with checked arithmetic and additive comparisons so `stage()` cannot revert; dust documented. | Up to (beneficiary count − 1) units per asset stay in the vault. |
| 10 | **Unauthorized contract calls** | Role checks everywhere; clone creation and initialization in one transaction; `initializer` one-shot; implementation initializers disabled (§8.3). | A third party can deploy their own look-alike vault or factory; only the UI registry check addresses that. |
| 11 | **Oracle and timestamp assumptions** | No oracles. `block.timestamp`, half-open intervals, day-scale floors in production. | Validator drift of seconds is accepted. |
| 12 | **Encrypted legacy key compromise** | Keys never touch backend or chain; Argon2id-protected kit; no key release in v1; feature experimental and planned, not built (§9). | If the kit and passphrase leak, documents leak. Key release to beneficiaries is **unsolved**. |

### 3.1 Lost owner wallet access (explicit)

If the owner is alive but loses their wallet key, **the protocol cannot recover it.** Guardian verification does not solve this: guardians can confirm only that check-ins stopped, not that the owner is alive, and they have no function that restores or transfers ownership. With no check-ins, the vault proceeds down the inheritance path, and if guardians approve and the challenge period elapses, the **beneficiaries receive the assets**. For a living owner who lost their key, that is a loss of assets to the beneficiaries.

Only off-chain mitigations exist: durable key backups, a hardware wallet, or a Safe (multisig) as owner address so the Safe's own signer set handles recovery. The protocol neither implements nor depends on these. UI and documentation must never describe guardians with words such as "recover", "restore" or "rescue" the owner's access.

## 4. Lifecycle race analysis

Transactions in one block execute in an order the sender does not control, so every pair must be safe in both orders.

### 4.1 Invariants (enforced by invariant tests)

- **I1** `executed` is set only by `finalize()`, only from CLAIMABLE, only once.
- **I2** After `executed`, no owner function succeeds (`checkIn`, `cancelInheritance`, `setTimings`, withdrawals, any configuration).
- **I3** Any claim implies `executed`. Recovery implies `!executed`. So no claim can follow a successful recovery.
- **I4** Approvals count only in `reviewRound`; recovery or a guardian-set change increments it; a vote is accepted only if its `expectedRound` equals the current round and the stage is GUARDIAN_REVIEW.
- **I5** Beneficiary bps sum to 10,000 whenever beneficiaries exist; `finalize()` reverts otherwise.
- **I6** Per asset, Σ claimed ≤ snapshot, and each beneficiary claims each asset at most once.
- **I7** Timing: `0 < warningWindow < checkInInterval`, grace > 0, challenge > 0, every duration within profile bounds, and `stage()` never reverts.
- **I8** Token statuses and snapshots are written only inside `finalize()` and never change afterwards.
- **I9** The guardian set is either empty or satisfies D14 (3 to 7 members, `2 ≤ threshold ≤ count − 1`) in every reachable state.

### 4.2 Ordering matrix

| # | Orderings | Result | Why it is safe |
|---|---|---|---|
| 1 | `checkIn` then `approve` | `approve` reverts (stale round, stage ACTIVE) | Recovery bumps the round and resets the timer |
| 2 | Quorum-completing `approve` then `checkIn` | Owner wins, vault ACTIVE, quorum cleared | `checkIn` clears `quorumReachedAt` and increments round |
| 3 | `checkIn` or `cancel` then `finalize` | `finalize` reverts (not CLAIMABLE) | Stage re-derived from the reset timer |
| 4 | `finalize` then `checkIn` or `cancel` | Recovery reverts, inheritance proceeds | **The one ordering where the owner loses.** Reachable only after the full review and challenge elapsed. Residual: a delayed or censored owner transaction (U6). Mitigated by the frontend flow in §10 |
| 5 | `claim` before `finalize` (same block) | `claim` reverts (not executed) | I3 |
| 6 | `checkIn`/`cancel` then `claim` | `claim` reverts | I3 |
| 7 | `withdraw` and `finalize` | Either order is consistent: withdraw first shrinks the snapshot; finalize first makes withdraw revert | Owner's rights end at `finalize` by design |
| 8 | Same guardian `approve` twice | Second reverts | Per-round vote map |
| 9 | `approve` and `setGuardians` | Cannot both succeed | Guardian changes only in ACTIVE/WARNING, approval only in GUARDIAN_REVIEW; stages are exclusive at any timestamp |
| 10 | Two `finalize` calls | Second reverts | I1 |
| 11 | Same beneficiary claims an asset twice, to the same or a different recipient, or reentrantly | Reverts | I6, flag before transfer, reentrancy guard |
| 12 | Deposit and `finalize` | A deposit mined first is snapshotted; after, `receive()` and `depositToken` revert; direct token transfers are ignored | Entitlements read only the stored snapshot |
| 13 | `setBeneficiaries`, `addToken`, `setTimings` vs `approve`/`finalize` | Mutually exclusive | Config only in ACTIVE/WARNING |
| 14 | Calls exactly at a stage boundary | Deterministic | Half-open, additive comparisons; boundary tests at −1/0/+1 s |
| 15 | `setTimings` and `checkIn` in one block | Either order valid; both leave `lastCheckIn = now` | Neither can move the vault to a later stage |
| 16 | `commit` (legacy) and `finalize` | Commit mined first is accepted; after, it reverts | Registry rejects executed vaults |
| 17 | `finalize` with too little gas | Reverts `InsufficientGas`; never marks honest tokens `FAILED` | EIP-150 guard (§5.2) |

## 5. ERC-20 assets

### 5.1 Rebasing and fee-on-transfer: what the balance-delta check can and cannot do

A balance-delta check compares the vault's token balance before and after **one** `transferFrom`. It can catch a token that takes a fee on that transfer. It **cannot**:

- detect rebasing, because balances change between transfers or without any transfer;
- guarantee future behaviour: a token (or its admin or upgrade) can become fee-bearing or rebasing later;
- cover tokens sent directly to the vault.

A rebasing token passes the check. Therefore rebasing tokens are excluded by **curation**: the factory's token list is fixed at construction and a vault can only allowlist tokens from it (ARCHITECTURE R3-2).

**Curation criteria** (applied by humans before deployment): standard ERC-20 semantics; non-rebasing; no transfer fees; no hooks or callbacks; admin features (pause, blacklist, upgrade) allowed only as a documented per-token trust assumption. Test-only mocks (rebasing, fee-on-transfer, hostile) live in `test/mocks` and are never deployed.

**Consequence of a downward rebase after finalization** (if curation failed): early claimers may be paid in full and later claimers' transfers fail, so shares become first-come-first-served for that token. A failed transfer reverts and rolls back the claimed flag, so a claim can be retried if the balance recovers. Other assets are unaffected. Σ claims never exceeds the snapshot. An upward rebase changes nothing (surplus unclaimable).

### 5.2 Snapshot probe attacks and controls

| Attack or failure | Control |
|---|---|
| Direct transfer after finalization to inflate shares | Entitlements read only stored snapshots. Surplus is unclaimable. |
| `balanceOf` reverts, burns gas, returns the wrong size, or returns a return-data bomb | Assembly `staticcall` with a gas cap, 32-byte output buffer, `returndatasize() == 32` required, no `returndatacopy`; any other result marks the token `FAILED` and finalization succeeds. |
| Empty return from a no-code or self-destructed token (would read as balance 0) | Size check rejects it as `FAILED`. |
| `balanceOf` returns `type(uint256).max` or any other 32-byte word | Accepted as a `uint256` snapshot (no `uint128` limit). `mulDiv` cannot overflow and an entitlement never exceeds the snapshot; claims for an absurd balance revert on insufficient balance, isolated to that token. |
| **Caller underfunds `finalize()` so an honest token runs out of gas inside its probe** | EIP-150 guard: before each probe require enough gas for the callee to receive the full cap plus margin, otherwise revert the whole `finalize()` (`InsufficientGas`). A token is `FAILED` for out-of-gas only if it had its full cap. Constants are provisional until measured and calibrated with the measurement tests and A48/A52. |
| Many tokens exhaust gas | Max 8 tokens; worst-case finalize gas measured. |
| Stateful lying token | Probed once, stored. |
| Reentrant callbacks | Probe is a `staticcall` (no state change); claims set the flag first and are `nonReentrant`. |
| Blacklisting token blocks a recipient | Only that beneficiary's claim for that token fails; they can redirect with `claimTokenTo` (§7). |
| Admin pause, blacklist or upgrade after the snapshot | Per-token trust assumption, isolated to that token. |
| Owner front-runs `finalize()` by withdrawing | Allowed (row 7). |

**FAILED tokens are permanent.** Statuses and snapshots are written once in `finalize()` (I8). There is no re-snapshot, rescue or admin path. A `FAILED` token has entitlement 0 for everyone, `claimToken` reverts, and its balance stays in the vault forever. A later resnapshot would reintroduce dependence on post-finalization balances, which is exactly what the snapshot design removes. `previewSnapshot()` lets the owner see a failing token beforehand, but it is informational and not binding.

## 6. Guardian conflict of interest

| Option | Pros | Cons |
|---|---|---|
| A. Allow overlap, warn in UI | Matches how families choose people | A guardian who gains from approval has a standing incentive |
| **B. Exclude beneficiaries from guardians (chosen)** | No guardian has a direct financial stake; simple to enforce and test | Families must find non-beneficiary guardians |
| C. Overlap allowed, beneficiary-guardian votes don't count | Looks flexible | Adds nothing, confuses the UI |
| D. Overlap allowed, require ≥ 1 non-beneficiary approval | Some flexibility | Partial conflict remains; more branches |

**Chosen: B**, enforced both ways on-chain; the owner is neither. It does not fix Sybil identities (one person controlling two addresses) or off-chain agreements, which the chain cannot see.

Collusion matters most when the owner is alive but cannot act. The final challenge does not help because the owner cannot call `checkIn()`; see §3.1. In the opposite failure, too many guardians lose their keys and quorum becomes impossible. D14 tolerates one missing guardian. Replacing guardians needs the owner, so after the owner is gone nothing can fix a dead quorum (U4).

## 7. Claim destinations (`claimETHTo`, `claimTokenTo`)

**Proposal:** include a minimal form (ARCHITECTURE R3-3). Signature-based delegated claims are rejected for v1.

| Threat | Analysis and control |
|---|---|
| Someone else redirects a beneficiary's funds | Impossible: `msg.sender` must be the beneficiary. Owner, guardians and third parties cannot claim for them. |
| Malicious or compromised frontend swaps the recipient | Real residual risk (U14). Controls: the plain claim is the default; `...To` sits behind "send to a different address", shows the full address and requires re-entering it; the wallet's own transaction preview is the last check. |
| Recipient is the vault or zero address | Rejected. |
| Recipient contract reverts or reenters | Revert rolls back the flag so the beneficiary can retry with another address; reentrancy guard and flag-before-transfer. |
| Repeated claim to a different recipient | Reverts (one claim per beneficiary per asset). |
| Stuck share (contract wallet rejecting ETH, token-blacklisted address) | The reason to include the feature. |
| Lost beneficiary key | **Not helped**: the caller must still be the beneficiary (U5). |
| Persistent redirection or stale state | None: no stored recipient, no `setRecipient`. |

## 8. Demo vs production, timing invariants, clone initialization

### 8.1 Demo vs production

- Two separate factory contracts with compile-time floors (ARCHITECTURE §6). `DemoVaultFactory` reverts at construction outside chain ids 31337 and 11155111.
- Each vault stores its profile and bounds and enforces them in every timing path. Each factory has its own legacy registry.
- The UI reads the profile from the vault, shows a persistent DEMO banner, defaults to production, and rejects vaults whose factory is not in `deployments.json`. Backend jobs and email subjects carry the profile.
- Deployment scripts print the profile, write it to `deployments.json`, and refuse to verify or register a demo factory on a non-test chain.
- Residual: someone can deploy their own factory with weak floors (U11).

### 8.2 Timing invariants

Enforced by one shared `TimingLib` (ARCHITECTURE R3-1): `0 < warningWindow < checkInInterval`, grace > 0, challenge > 0, profile floors, a 3650-day maximum per duration, `uint64` storage, checked arithmetic and additive comparisons. `setTimings` validates the whole set atomically and resets `lastCheckIn`. Rationale: without `warning < interval` a vault could start in WARNING; without positive grace or challenge the owner's recovery window vanishes; an arithmetic revert inside `stage()` would brick the vault.

### 8.3 Clone initialization

Factory creation and `initialize` run in one function in one transaction (ARCHITECTURE R3-5). No other transaction can be ordered between them, and a failed initialization reverts the clone too. The implementation's initializers are disabled, the owner is always `msg.sender` of `createVault`, and the implementation has no `selfdestruct` or `delegatecall`. Unregistered look-alike vaults are possible but are rejected by `isVault` checks in the registry and UI.

## 9. Digital Legacy (experimental, planned for v1, not built)

- v1 plan: client-side encryption, ciphertext on IPFS, a bound commitment, and a passphrase-protected kit. It does **not** release keys to beneficiaries.
- **An on-chain release flag does not provide confidentiality**: chain data and IPFS are public. None exists in the design.
- No encryption references (wrapped keys, envelope CIDs, salts, KDF parameters, beneficiary associations) are published on-chain, in events or in the backend.

| Threat | Control | Residual |
|---|---|---|
| Kit theft followed by offline passphrase guessing | Argon2id (64 MiB, 3 iterations, 1 lane), 16-byte random salt, 12-character minimum, generated six-word suggestion | A weak passphrase is still weak; Argon2id slows guessing, it does not stop it (U15) |
| KDF downgrade or tampered kit | Header authenticated as AES-GCM AAD; floor enforced on open; no PBKDF2 fallback | None known at design level |
| Wrong-vault or wrong-chain kit | `chainId` and vault in AAD; refused on mismatch | |
| Nonce or key reuse | Random 96-bit nonce per encryption; per-document keys via HKDF | |
| Malicious or backdoored Argon2 WASM library | Pinned version, reviewed, RFC 9106 vector checked in CI | Supply-chain risk remains (U15) |
| Commitment replay across vault, chain, registry or ordering ambiguity | Registry-computed commitment over version, chain id, registry, vault, owner, sequence and manifest hash; `abi.encode` only (ARCHITECTURE R3-8) | A commitment proves only that this owner committed this ciphertext; not authenticity, confidentiality or availability |
| Metadata leakage | No CIDs or hashes of plaintext on-chain; `manifestHash` itself is not emitted | Ciphertext size and timing on IPFS are visible |
| Delivery of kit and passphrase to beneficiaries | Out of protocol | **Unsolved** (U9) |

A secure key-release architecture must be designed and reviewed before any release action is exposed.

## 10. Finalization race: frontend safeguards

The owner-versus-`finalize()` ordering cannot be removed on-chain (§4 row 4). The frontend flow (ARCHITECTURE R3-7) exists so that no one finalizes accidentally or with stale information and the owner is warned: fresh on-chain read using block time; modal with irreversible warning; checkbox plus typed `EXECUTE` plus 3-second delay; re-read plus `staticCall` simulation before any wallet prompt; no finalize-and-claim combination; the relayer never calls `finalize()`; owner banner with absolute UTC deadline and a configurable suggested priority fee (with a user-visible maximum, never presented as guaranteeing ordering) for recovery; reminders at quorum, midpoint and final quarter. These reduce accident and delay risk. They do not stop a determined beneficiary acting after the challenge ends, or a censored owner transaction.

## 11. Test plan (to be written in Phase 2 and run for real)

None of these exists yet.

### 11.1 On-chain tests

| ID | Scenario | Must demonstrate |
|---|---|---|
| A1 | Direct ERC-20 transfer after `finalize()` | Entitlements and Σ claims unchanged; surplus unclaimable |
| A2 | Forced ETH (`selfdestruct`) after `finalize()` | No effect; `receive()` reverts when executed |
| A3 | Direct token transfer before `finalize()` | Counted in the snapshot exactly once |
| A4 | Sub-threshold guardians colluding | Cannot advance or move funds |
| A5 | Threshold guardians colluding, owner alive and checks in | Process resets; votes stale |
| A6 | Threshold guardians colluding, owner silent | Reaches CLAIMABLE as designed; payouts only to configured beneficiaries; documented as expected |
| A7 | Guardian added as beneficiary, beneficiary as guardian, owner in either role | All rejected |
| A8 | Stale approvals: after `checkIn`, `cancel`, guardian removal, wrong `expectedRound` | Never counted |
| A9 | Owner recovery and `finalize` in one block, both orders | Exactly one wins; no mixed state; no claim after recovery |
| A10 | Repeated claims, non-beneficiary claim, claim before `executed` | All revert |
| A11 | Reentrancy via a malicious ETH-receiving beneficiary into every external function | Blocked or harmless |
| A12 | Token transfer returns false, reverts or returns nothing | `SafeERC20` handles; claim isolated |
| A13 | Reentrant token callback during transfer | Blocked |
| A14 | Blacklisted beneficiary address | Only that claim fails |
| A15 | 9th token added | Reverts |
| A16 | Demo factory deployed on a disallowed chain id | Reverts (via `vm.chainId`; fallback: a second network configuration with chain id 1) |
| A17 | Fuzz: random interleavings of checkIn, approve, advance, finalize, claim, withdraw, setTimings, time warp | I1–I9 hold |
| A18 | Owner `withdraw` vs `finalize`, both orders | Row 7 outcomes |
| A19 | `depositToken`, `receive()` and direct transfers around `finalize()` | Row 12 outcomes |
| A20 | Any config change outside ACTIVE/WARNING or after `executed` | Reverts |
| A21 | Guardian removal via `setGuardians` resets the round; `approve` vs `setGuardians` | Row 9 outcomes |
| A22 | `checkIn` and `approve` in one block, both orders | Rows 1–2 outcomes |
| A23 | Zero address, duplicates, owner as beneficiary, bps ≠ 10,000, over-max counts | All rejected |
| A24 | `warning == 0`, `== interval`, `> interval`; `interval − 1` accepted | Invalid rejected, boundary valid accepted |
| A25 | Grace or challenge `== 0`; each at floor, floor − 1, max, max + 1, in both profiles | Exact boundary behaviour |
| A26 | All four durations at maximum | `stage()` and every view still callable at every boundary |
| A27 | Each boundary (warning start, deadline, grace end, challenge end) at −1/0/+1 s | Correct stage |
| A28 | `setTimings`: invalid combination of individually valid fields; stage restriction; reset of `lastCheckIn` | Atomic validation; cannot advance stage |
| A29 | Production vault given demo-level timings; demo vault below demo floors | Reverts |
| A30 | Fuzz timings and timestamps | `stage()` never reverts; boundaries strictly ordered; stage monotone without recovery |
| A31 | Timestamps near 2^40; static check for `unchecked` in timing code | No overflow or underflow |
| A32 | Rebasing mock `addToken` on a factory whose curated list excludes it | Reverts `NotSupported` |
| A33 | Rebasing mock deposit on a **test-only** factory that includes it | Balance-delta check **passes** (documents its limit) |
| A34 | Downward rebase after finalization (same test-only factory) | Σ claims ≤ snapshot; early claims succeed, later fail; failed claim retryable; other assets unaffected |
| A35 | Upward rebase after finalization; downward rebase before finalization | No entitlement change; snapshot reflects pre-finalize balance |
| A36 | Fee-on-transfer deposit; curated-list mutators | Deposit rejected; no function can change the list |
| A37 | `claimETHTo` and `claimTokenTo` by a beneficiary | Pays recipient, marks claimed; later claim to anyone reverts |
| A38 | Owner, guardian or stranger calls `...To` | Reverts |
| A39 | Recipient zero, the vault, or a reverting contract | Reverts; flag rolled back; retry succeeds |
| A40 | Beneficiary contract rejecting ETH; token-blacklisted beneficiary | Redirect succeeds |
| A41 | Reentrant recipient; event contents | Blocked; event has beneficiary and recipient |
| A42 | Fuzz recipients and orders | Σ paid ≤ snapshot; nothing before `executed` |
| A43 | Probe return sizes 0, 31, 33, 64 and a huge blob | `FAILED`; finalize succeeds |
| A44 | Probe revert, including huge revert data | `FAILED` |
| A45 | Infinite-loop or out-of-gas callee | `FAILED` after its full cap; gas bounded |
| A46 | Probe value `type(uint256).max`, a mid-range value, and `0` | All accepted as snapshots; no overflow; claims for the max value revert on insufficient balance without affecting other assets |
| A47 | No-code token at finalize | `FAILED`; `addToken` rejects no-code tokens |
| A48 | **Gas-limit sweep** over many gas limits | Each run either reverts or produces identical statuses and snapshots; never a `FAILED` caused by starvation; constants calibrated |
| A49 | After finalize, a `FAILED` token becomes healthy | Entitlement stays 0; `claimToken` reverts; no function can change snapshots (selector audit plus attempts) |
| A50 | After finalize, a healthy token's balance changes | Entitlement unchanged |
| A51 | `previewSnapshot()` vs `finalize()` in the same state | Identical results |
| A52 | One `FAILED` token; 8 hostile tokens | ETH and other tokens claimable; finalize gas measured and recorded |
| A53 | Token returning different values per call | Probed once |
| A54 | `initialize` on a created clone by any caller | Reverts |
| A55 | `initialize` on the implementation | Reverts (initializers disabled) |
| A56 | Invalid creation params | Whole tx reverts: no event, `isVault` false, no code at the predicted address |
| A57 | `initialize` attempt at the predicted address before creation | No effect on the later vault |
| A58 | Third-party clone initialized by an attacker | `isVault` false; registry rejects |
| A59 | Malicious owner contract creating a vault and re-initializing it in the same tx | Reverts; owner is always the caller |
| A60 | Static check: no `selfdestruct` or `delegatecall` in the implementation | Clean |
| A61 | `computeCommitment` vs the TypeScript implementation on a golden vector | Identical |
| A62 | Fuzz: change any single field | Commitment changes |
| A63 | Same manifest hash in two vaults; replay on another vault | Different commitments; `verify` false |
| A64 | Different chain id | Different commitment (harness with an explicit chain id, or `vm.chainId`) |
| A65 | Two registries (production, demo) | Different commitments |
| A66 | Sequence progression and wrong sequence or version | Increments by one; `verify` false |
| A67 | Non-owner, non-factory vault, zero hash, executed vault | Reverts |
| A68 | Event contents | No manifest hash or CID emitted |

### 11.2 Frontend, backend and cryptography tests

| ID | Scenario | Must demonstrate |
|---|---|---|
| F1 | Finalize visibility | Shown only after a fresh on-chain CLAIMABLE read using block time; re-read on click |
| F2 | Confirmation gating | Needs 3-second delay, checkbox and typed `EXECUTE`; closing sends nothing |
| F3 | Pre-send re-read and simulation | Changed stage or reverting simulation aborts with the reason and no wallet prompt |
| F4 | Modal content | Irreversibility text, vault address, profile, snapshot preview with `FAILED` tokens flagged |
| F5 | Owner banners | Shown in FINAL_CHALLENGE and CLAIMABLE with UTC deadline, block-time countdown and Check in / Cancel action |
| F6 | Recovery fee | Any suggested priority fee is configurable, has a user-visible maximum, and the UI never claims it guarantees ordering |
| F7 | After finalize | Recovery disabled; "executed, irreversible" shown; pending-recovery "too late" message |
| F8 | No combined finalize-and-claim | Claim controls appear only after `executed` reads true |
| F9 | Unknown-factory vault; demo vault | Unknown rejected; DEMO banner on every page; production default |
| B1 | Relayer | Selector allowlist contains only `advance()`; `finalize()` is rejected; reminders scheduled at quorum, midpoint and final quarter |
| K1 | Argon2id library | Matches the RFC 9106 test vector with the pinned build |
| K2 | Kit round trip | Decrypts to original contents |
| K3 | Wrong passphrase | Fails the GCM tag check |
| K4 | Tamper with any header byte | Fails |
| K5 | KDF parameters below floor on open | Rejected |
| K6 | Kit for another vault or chain | Refused |
| K7 | 1,000 kits | No repeated salt or nonce |
| K8 | Canary plaintext, passphrase and key | Never appear in outbound requests, localStorage, sessionStorage, IndexedDB, URLs or logs |
| K9 | WASM unavailable | Feature disabled with a message; no fallback |

## 12. Unresolved risk register

| ID | Risk | Status |
|---|---|---|
| U1 | Owner key compromise | Unsolved |
| U2 | **Owner alive but key lost: assets may pass to beneficiaries** | Unsolved, documented (§3.1) |
| U3 | Sybil or off-chain collusion between guardians and beneficiaries | Unsolved; reduced by D13 |
| U4 | Guardian quorum becomes impossible | Unsolved; mitigated only by spare guardians |
| U5 | Beneficiary loses key before claiming: share locked forever (`...To` does not help) | Unsolved |
| U6 | Owner's recovery transaction delayed or censored past `finalize()` | Residual; reduced by §10 |
| U7 | `FAILED` tokens, non-allowlisted tokens and post-finalization surplus stranded permanently | Accepted by design |
| U8 | Token admin powers (pause, blacklist, upgrade) after the snapshot | Per-token trust assumption |
| U9 | Secure key release for Digital Legacy, and delivery of kit and passphrase to beneficiaries | Unsolved; feature stays experimental |
| U10 | Backend notifications are best-effort and can be withheld | Accepted |
| U11 | Look-alike factory or vault with weak parameters | UI-level mitigation only |
| U12 | No professional audit | Open; required before any production-readiness claim |
| U13 | Curation error: a rebasing or exotic token enters the immutable list; adding tokens needs a new factory | Human process; harm limited to that token |
| U14 | Compromised frontend swaps the recipient in a `...To` claim | Residual; wallet preview is the last defense |
| U15 | Weak passphrase, kit theft, or Argon2 WASM supply-chain compromise | Residual |

## 13. Before any Sepolia deployment

All tests in §11 executed with recorded output, static analysis (for example Slither) run and findings triaged, finalize gas bound recorded, the gas-sweep constants calibrated, and this document updated to reflect what was actually verified rather than designed.
