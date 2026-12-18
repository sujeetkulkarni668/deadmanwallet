# File manifest

Status vocabulary: **written** = exists, NOT compiled or run by the developer; **partly executed** = some tests were run by the assistant under a minimal test shim (see below); **verified** = compiled and run on the developer's machine with recorded output. **Nothing is verified yet.**

## Executed by the assistant (limited, offline)

- `backend/tests/planner.test.ts`, `forkPoint.test.ts`, `templates.test.ts`: 20 test cases PASSED under a hand-written minimal vitest-compatible shim (not real vitest).
- `tsc 6.0.3 --strict` type-check PASSED for `planner.ts`, `templates.ts`, `forkPoint.ts`, `bytes.ts` (the files with no third-party imports).
- `scripts/check-syntax.mjs` (real TypeScript parser) reports no syntax errors in backend and Digital Legacy TypeScript.
- Everything else, including all Solidity, has never been compiled or run.

## Files present

| Path | Area |
|---|---|
| `README.md` | Root |
| `backend/.gitignore` | Backend |
| `backend/.npmrc` | Backend |
| `backend/package.json` | Backend |
| `backend/prisma/migrations/20261201000000_init/migration.sql` | Backend database |
| `backend/prisma/migrations/migration_lock.toml` | Backend database |
| `backend/prisma/schema.prisma` | Backend database |
| `backend/src/api/authRoutes.ts` | Backend |
| `backend/src/api/deps.ts` | Backend |
| `backend/src/api/health.ts` | Backend |
| `backend/src/api/legacyRoutes.ts` | Backend |
| `backend/src/api/notificationRoutes.ts` | Backend |
| `backend/src/api/vaultRoutes.ts` | Backend |
| `backend/src/app.ts` | Backend |
| `backend/src/auth/sessions.ts` | Backend |
| `backend/src/auth/siwe.ts` | Backend |
| `backend/src/chain/abi.generated.ts` | Backend |
| `backend/src/chain/provider.ts` | Backend |
| `backend/src/chain/vaultReader.ts` | Backend |
| `backend/src/config/env.ts` | Backend |
| `backend/src/database/prisma.ts` | Backend |
| `backend/src/indexer/forkPoint.ts` | Backend |
| `backend/src/indexer/indexer.ts` | Backend |
| `backend/src/indexer/serialize.ts` | Backend |
| `backend/src/middleware/auth.ts` | Backend |
| `backend/src/middleware/errors.ts` | Backend |
| `backend/src/middleware/rateLimit.ts` | Backend |
| `backend/src/notifications/email.ts` | Backend |
| `backend/src/notifications/planner.ts` | Backend |
| `backend/src/notifications/service.ts` | Backend |
| `backend/src/notifications/templates.ts` | Backend |
| `backend/src/notifications/verification.ts` | Backend |
| `backend/src/scheduler/relayer.ts` | Backend |
| `backend/src/scheduler/scheduler.ts` | Backend |
| `backend/src/server.ts` | Backend |
| `backend/src/services/vaults.ts` | Backend |
| `backend/src/types/express.d.ts` | Backend |
| `backend/src/validation/schemas.ts` | Backend |
| `backend/tests/env.test.ts` | Backend tests |
| `backend/tests/forkPoint.test.ts` | Backend tests |
| `backend/tests/planner.test.ts` | Backend tests |
| `backend/tests/relayer.test.ts` | Backend tests |
| `backend/tests/serialize.test.ts` | Backend tests |
| `backend/tests/sessions.test.ts` | Backend tests |
| `backend/tests/siwe.test.ts` | Backend tests |
| `backend/tests/templates.test.ts` | Backend tests |
| `backend/tsconfig.json` | Backend |
| `backend/vitest.config.ts` | Backend |
| `contracts/.env.example` | Contracts tooling |
| `contracts/.gitignore` | Contracts tooling |
| `contracts/.npmrc` | Contracts tooling |
| `contracts/contracts/DemoVaultFactory.sol` | Contracts |
| `contracts/contracts/GuardianModule.sol` | Contracts |
| `contracts/contracts/InheritanceVault.sol` | Contracts |
| `contracts/contracts/LegacyManager.sol` | Contracts |
| `contracts/contracts/ProductionVaultFactory.sol` | Contracts |
| `contracts/contracts/TimingLib.sol` | Contracts |
| `contracts/contracts/TokenProbeLib.sol` | Contracts |
| `contracts/contracts/VaultFactoryBase.sol` | Contracts |
| `contracts/contracts/VaultTypes.sol` | Contracts |
| `contracts/contracts/interfaces/IInheritanceVault.sol` | Contracts |
| `contracts/contracts/interfaces/IVaultFactory.sol` | Contracts |
| `contracts/contracts/test-support/BadTransferToken.sol` | Solidity test support |
| `contracts/contracts/test-support/BeneficiaryActor.sol` | Solidity test support |
| `contracts/contracts/test-support/FeeOnTransferToken.sol` | Solidity test support |
| `contracts/contracts/test-support/LegacyCommitmentHarness.sol` | Solidity test support |
| `contracts/contracts/test-support/MaliciousVaultCreator.sol` | Solidity test support |
| `contracts/contracts/test-support/MockERC20.sol` | Solidity test support |
| `contracts/contracts/test-support/ProbeToken.sol` | Solidity test support |
| `contracts/contracts/test-support/RebasingToken.sol` | Solidity test support |
| `contracts/contracts/test-support/TimingLibHarness.sol` | Solidity test support |
| `contracts/contracts/test-support/TokenProbeHarness.sol` | Solidity test support |
| `contracts/contracts/tests/Beneficiaries.t.sol` | Solidity tests |
| `contracts/contracts/tests/Claims.t.sol` | Solidity tests |
| `contracts/contracts/tests/Factory.t.sol` | Solidity tests |
| `contracts/contracts/tests/FinalizeProbe.t.sol` | Solidity tests |
| `contracts/contracts/tests/Guardians.t.sol` | Solidity tests |
| `contracts/contracts/tests/Legacy.t.sol` | Solidity tests |
| `contracts/contracts/tests/Lifecycle.t.sol` | Solidity tests |
| `contracts/contracts/tests/Probe.t.sol` | Solidity tests |
| `contracts/contracts/tests/Timing.t.sol` | Solidity tests |
| `contracts/contracts/tests/TokenAccounting.t.sol` | Solidity tests |
| `contracts/contracts/tests/VaultFixture.t.sol` | Solidity tests |
| `contracts/contracts/tests/VaultInvariants.t.sol` | Solidity tests |
| `contracts/hardhat.config.ts` | Contracts tooling |
| `contracts/package.json` | Contracts tooling |
| `contracts/scripts/check-size.mjs` | Contracts tooling |
| `contracts/scripts/static-checks.test.mjs` | Contracts tooling |
| `contracts/tsconfig.json` | Contracts tooling |
| `docs/ARCHITECTURE.md` | Docs |
| `docs/FILE_MANIFEST.md` | Docs |
| `docs/KNOWN_LIMITATIONS.md` | Docs |
| `docs/PHASE2_STAGE1_SPEC_VERIFICATION.md` | Docs |
| `docs/SECURITY.md` | Docs |
| `docs/TESTING.md` | Docs |
| `frontend/src/contracts/abi.generated.ts` | Frontend |
| `frontend/src/features/legacy/bundle.test.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/bundle.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/bytes.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/commitment.test.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/commitment.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/crypto.test.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/crypto.ts` | Digital Legacy crypto |
| `frontend/src/features/legacy/ipfs.ts` | Digital Legacy crypto |
| `scripts/check-syntax.mjs` | Repo scripts |
| `scripts/sync-shared.mjs` | Repo scripts |
| `shared/constants/abi.json` | Shared |
| `shared/test-vectors/legacy-commitment.json` | Shared |

## Not started

| Area | What is missing |
|---|---|
| Frontend app | Vite/Tailwind/shadcn scaffolding, wallet context, contract read/write layer, transaction flow, all 12 pages, finalize confirmation dialog, Digital Legacy UI, frontend tests |
| Contract tests | A9, A13, A14, A18, A22, A53, A57 not written; parts of A19, A48, A56 pending |
| Contract deployment | `deploy.mjs`, `export-abis.mjs`, `check-abi-sync.mjs`, deployments records |
| Backend | Integration tests (database, indexer against a node), Dockerfile |
| Infrastructure | `docker-compose.yml`, root `package.json`, root `.env.example`, CI workflow |
| Documentation | `THREAT_MODEL.md`, `API.md`, `CONTRACTS.md`, `DEPLOYMENT.md`, `OPERATIONS.md` |
| Verification | Compile and run everything on a real machine, gas calibration, static analysis, contract size check |
