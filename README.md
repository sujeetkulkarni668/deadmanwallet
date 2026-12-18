# DeadMan's Wallet

A programmable Ethereum digital inheritance protocol. An owner creates an EIP-1167 inheritance vault, deposits ETH and curated ERC-20 tokens, configures beneficiaries (in exact integer basis points summing to 10,000) and guardians (3–7 members with `2 <= threshold <= count - 1`), and keeps the vault alive via periodic check-ins.

If check-ins stop, the vault progresses through an explicit, contract-enforced state machine:
`ACTIVE` → `WARNING` → `GRACE_PERIOD` → `GUARDIAN_REVIEW` → `FINAL_CHALLENGE` → `CLAIMABLE` → `EXECUTED`.

> **Disclaimer:** Inactivity is not proof of death, incapacity, or consent. This is programmable digital succession, not a legally valid will. Software is **unaudited** and intended for local/Sepolia testnet use only.

## Architecture

- **`contracts/`** — Hardhat 3 + Solidity `0.8.34` (`InheritanceVault`, `GuardianModule`, `LegacyManager`, `ProductionVaultFactory`, `DemoVaultFactory`, `TimingLib`, `TokenProbeLib`). No proxy admin, no upgradeability, no pause, no emergency admin withdrawal.
- **`backend/`** — Node.js + Express + TypeScript + PostgreSQL + Prisma ORM + `pg-boss` scheduler + SIWE authentication + blockchain event indexer + best-effort email notifications. Never a custodian.
- **`frontend/`** — React + TypeScript + Vite + Tailwind CSS + `ethers` v6 + TanStack Query + MetaMask integration + client-side Argon2id / AES-256-GCM Digital Legacy encryption.
- **`shared/`** — Single source of truth for human-readable ABIs (`shared/constants/abi.json`) and commitment test vectors.
- **`docs/`** — [ARCHITECTURE.md](docs/ARCHITECTURE.md), [SECURITY.md](docs/SECURITY.md), [TESTING.md](docs/TESTING.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [PRODUCTION.md](docs/PRODUCTION.md), [KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## Production & Vercel Architecture

- **Frontend (`frontend/`) → Vercel:** Static Vite SPA configured via [vercel.json](vercel.json) and [frontend/vercel.json](frontend/vercel.json) with SPA rewrites (`/(.*) -> /index.html`) and security headers. Zero private keys or pinning secrets are bundled.
- **Backend (`backend/`) → Persistent Node.js Host (Railway / Render / Fly.io via [backend/Dockerfile](backend/Dockerfile)):** Runs Express API, Sepolia event indexer, and `pg-boss` notification scheduler. Express enables `trust proxy` and `SameSite=None; Secure` cookies in `NODE_ENV=production` for cross-origin SIWE auth with Vercel.
- **PostgreSQL & IPFS:** Managed PostgreSQL 16+ and a Kubo/pinning proxy. See [docs/PRODUCTION.md](docs/PRODUCTION.md) for the complete production environment variable reference and deployment steps.

# Ethereum Sepolia Deployment

| Detail | Value |
|---|---|
| Network | Ethereum Sepolia |
| Chain ID | `11155111` |
| Deployment date | `2026-12-18T20:39:37.925Z` (2026-12-19 02:09 IST) |
| Deployer address | `0xf97EADeBB754aB108d83cb8dFA4dae8799dfba25` |
| Solidity version | `0.8.34` |
| Compiler settings | EVM `cancun`, Optimizer enabled (`runs: 200`) |
| ProductionVaultFactory | [`0x761a58D938C7a2aB5da62e4D5d26D76bc828c534`](https://sepolia.etherscan.io/address/0x761a58D938C7a2aB5da62e4D5d26D76bc828c534#code) (Verified) |
| InheritanceVault (Prod Implementation) | [`0x9CdAfF612AbAB396c4D2f27300680253889e4773`](https://sepolia.etherscan.io/address/0x9CdAfF612AbAB396c4D2f27300680253889e4773#code) (Verified) |
| GuardianModule | Inherited into `InheritanceVault` (`0x9CdAfF612AbAB396c4D2f27300680253889e4773`) |
| LegacyManager (Production) | [`0x94514240D5256e29EB82eAf1EcF5990F2609b7A2`](https://sepolia.etherscan.io/address/0x94514240D5256e29EB82eAf1EcF5990F2609b7A2#code) (Verified) |
| DemoVaultFactory | [`0x96F46Fe0dEE330c41a5d22f4831247167D5438F9`](https://sepolia.etherscan.io/address/0x96F46Fe0dEE330c41a5d22f4831247167D5438F9#code) (Verified) |
| InheritanceVault (Demo Implementation) | `0x3B419d4DEd4b276a1257C24F7c4E2501a4e2C7B4` |
| LegacyManager (Demo) | [`0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733`](https://sepolia.etherscan.io/address/0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733#code) (Verified) |
| ProductionFactory Deployment Tx | [`0x4d7f5015b04b9168fba23ca8ce409219f58402707e6ca084de575542260283fa`](https://sepolia.etherscan.io/tx/0x4d7f5015b04b9168fba23ca8ce409219f58402707e6ca084de575542260283fa) (Block `12365079`) |
| Production LegacyManager Deployment Tx | [`0x1371956ee30b8ce9a6f5038a5a3e39843bc004e856ce41013759c58b5a01edc1`](https://sepolia.etherscan.io/tx/0x1371956ee30b8ce9a6f5038a5a3e39843bc004e856ce41013759c58b5a01edc1) (Block `12365080`) |
| DemoFactory Deployment Tx | [`0x30f08971e1350e80f8a210c521a9833aebff72d3023791933355161611dc7c54`](https://sepolia.etherscan.io/tx/0x30f08971e1350e80f8a210c521a9833aebff72d3023791933355161611dc7c54) (Block `12365081`) |
| Demo LegacyManager Deployment Tx | [`0xd6fc00497d2122cd390ff96b283015d67e6d58fcb661a75204e6c2417cf74508`](https://sepolia.etherscan.io/tx/0xd6fc00497d2122cd390ff96b283015d67e6d58fcb661a75204e6c2417cf74508) (Block `12365082`) |
| Block explorer | https://sepolia.etherscan.io |

### Live Sepolia End-to-End Verification Transactions
Executed via `npm --prefix contracts run verify:sepolia` against `ProductionVaultFactory` (`0x761a58D938C7a2aB5da62e4D5d26D76bc828c534`):
- **Verified Production Vault Created:** [`0x17091071061F80061558e7213832DB4DF59129ab`](https://sepolia.etherscan.io/address/0x17091071061F80061558e7213832DB4DF59129ab) — Tx [`0x563535b4437a636e32a2a6c2ed00d4fa268f7000a67a097b09b7d1920dd47591`](https://sepolia.etherscan.io/tx/0x563535b4437a636e32a2a6c2ed00d4fa268f7000a67a097b09b7d1920dd47591)
- **Deposit 0.001 ETH:** Tx [`0x8219e0643b6a14b79e7415acdabc02f2a859fd5840fb638978bb6d7a16872801`](https://sepolia.etherscan.io/tx/0x8219e0643b6a14b79e7415acdabc02f2a859fd5840fb638978bb6d7a16872801)
- **Configure Beneficiaries (10,000 bps):** Tx [`0xb4dfea013f2fd4966fdbafdfbc10870311614934737afe349f2e4c8a3336ab23`](https://sepolia.etherscan.io/tx/0xb4dfea013f2fd4966fdbafdfbc10870311614934737afe349f2e4c8a3336ab23)
- **Configure Guardians (2-of-3 quorum):** Tx [`0xe2869bf16e26d4237586e8e4dba07232675c2193df33568393fc71a8482f9de7`](https://sepolia.etherscan.io/tx/0xe2869bf16e26d4237586e8e4dba07232675c2193df33568393fc71a8482f9de7)
- **Owner Check-In:** Tx [`0xc38e7cd591765aa0eb8f21c4ec4b39136ac1978250527dd74ed4ddd058f73801`](https://sepolia.etherscan.io/tx/0xc38e7cd591765aa0eb8f21c4ec4b39136ac1978250527dd74ed4ddd058f73801)
- **Digital Legacy Commitment:** Tx [`0x697357d4bb3f180271cb991f64c274f0c1372bd9b13b8bfd8b0c950eea76357c`](https://sepolia.etherscan.io/tx/0x697357d4bb3f180271cb991f64c274f0c1372bd9b13b8bfd8b0c950eea76357c)

### Sepolia Faucets
- https://cloud.google.com/application/web3/faucet/ethereum/sepolia
- https://www.alchemy.com/faucets/ethereum-sepolia
- https://sepolia-faucet.pk910.de/

## Quick Start & Testing

```bash
# 1. Install dependencies
npm --prefix contracts install
npm --prefix backend install
npm --prefix frontend install

# 2. Build all packages
npm run build

# 3. Run all automated test suites
npm run test

# 4. Verify ABI synchronization
npm run check:abi
```

## Running the Full Stack Against Sepolia

1. **Start PostgreSQL & IPFS** (requires Docker):
   ```bash
   docker compose up -d
   ```
2. **Environment files:** Configured from `.env.example` templates in `contracts/.env`, `backend/.env`, and `frontend/.env`. Never commit `.env` files or expose `DEPLOYER_PRIVATE_KEY` to `frontend/`.
3. **Run database migrations & start backend**:
   ```bash
   cd backend
   npm run prisma:generate
   npm run prisma:deploy
   npm run build && npm run start
   ```
4. **Start frontend**:
   ```bash
   cd frontend
   npm run dev
   ```

## Known Limitations & Troubleshooting

- **Digital Legacy:** Experimental. Client-side Argon2id + AES-256-GCM encryption works, but there is **no automated post-inheritance key release**; owners must share the recovery kit and passphrase out-of-band.
- **Wrong network in MetaMask:** Click **Switch to Sepolia** in the Connect page; the app automatically prompts MetaMask to add Sepolia (`0xaa36a7`) if not yet configured.
- **Indexer / Notifications unavailable:** If PostgreSQL or the backend is offline, all on-chain vault actions still work directly through MetaMask.
