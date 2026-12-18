# Testing

**Nothing below has been executed.** Every test in this repository was written without access to a compiler. Expect compile errors and failing tests on the first run; fix them from the real output, and only then record results.

## Commands (run on your machine, inside `contracts/`)

```bash
npm run build
npm run size
npm run test:solidity     # Hardhat 3 Solidity tests: unit, fuzz, invariant (contracts/tests/*.t.sol)
npm run test:static       # bytecode and ABI checks
npm run test:mocha        # TypeScript tests (none written yet)
```

## Files

| File | Purpose |
|---|---|
| `contracts/tests/VaultFixture.t.sol` | Shared setup: factory, vault, tokens, actors, lifecycle helpers |
| `contracts/tests/Timing.t.sol` | TimingLib: relationships, floors, maxima, boundaries, fuzz, extreme timestamps |
| `contracts/tests/Probe.t.sol` | TokenProbeLib: strict return validation, gas behaviour, first gas measurements |
| `contracts/tests/Lifecycle.t.sol` | Stages, recovery, configuration lock, `setTimings`, `advance`, `finalize` preconditions |
| `contracts/tests/Guardians.t.sol` | Guardian rules, exclusivity, quorum, stale votes, collusion scenarios |
| `contracts/tests/Beneficiaries.t.sol` | Allocation rules |
| `contracts/tests/TokenAccounting.t.sol` | Deposits, withdrawals, direct transfers, rebasing, fee-on-transfer, bad transfers |
| `contracts/tests/Claims.t.sol` | Claims, alternate recipients, reentrancy, rounding dust, fuzz |
| `contracts/tests/FinalizeProbe.t.sol` | FAILED tokens, preview, low gas, gas measurements |
| `contracts/tests/Factory.t.sol` | Creation, clone initialization, chain gate, curated list |
| `contracts/tests/Legacy.t.sol` | Bound commitments and the golden vector |
| `contracts/tests/VaultInvariants.t.sol` | Handler-driven invariants |
| `contracts/scripts/static-checks.test.mjs` | A60, A31 (static part), A36 (ABI part), no hidden admin |
| `contracts/scripts/check-size.mjs` | Contract size limits |

## Coverage of the 68 on-chain test IDs

"Written" means the test source exists. It does not mean it compiles or passes.

| Status | IDs |
|---|---|
| Written (Solidity) | A1, A2, A3, A4, A5, A6, A7, A8, A10, A11, A12, A15, A16, A17, A20, A21, A23, A24, A25, A26, A27, A28, A29, A30, A32, A33, A34, A35, A36, A37, A38, A39, A40, A41, A42, A43, A44, A45, A46, A47, A49, A50, A51, A52, A54, A55, A58, A59, A61, A62, A63, A64, A65, A66, A67, A68 |
| Written (static script) | A31 (static part), A36 (ABI part), A60 |
| Written but only partly covers the ID | A19 (single-transaction outcomes only), A48 (one low-gas case; the gas-limit sweep is pending), A56 (the predicted-address part is pending) |
| **Not written** | A9, A13, A14, A18, A22, A53, A57 |

Why those are missing:

- A9, A18, A22 (two transactions in one block, both orders) and the sweep part of A48 and A57 need mining control and raw transactions. They belong in TypeScript, and the Hardhat 3 network API has not been verified here.
- A13 needs a token that reenters the vault from inside `transfer`. The mock is not written.
- A14 needs a token with a recipient blacklist. The mock is not written.
- A53 (a token that lies differently on each call): a `staticcall` cannot write state, so a token cannot count calls. Only values derived from gas or block data can differ. No test written.

## Measurements still required

The gas constants are provisional. Run `npm run test:solidity`, copy the `MEASURED ...` lines printed by `Probe.t.sol` and `FinalizeProbe.t.sol`, and send them back. Until then nothing may be called calibrated.
