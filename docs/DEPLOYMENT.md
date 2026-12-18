# Deployment & Operations Guide

## 1. Prerequisites
- Node.js >= 22.10.0 and npm >= 10
- PostgreSQL 16 (via `docker compose up -d postgres` or managed instance)
- Optional: IPFS Kubo node (via `docker compose up -d ipfs`) for Digital Legacy
- MetaMask (or EIP-1193 browser wallet) on Sepolia (chainId `11155111`) or Local Hardhat (`31337`)

## 2. Smart Contract Deployment

### Local Hardhat Network
```bash
cd contracts
npm run build
npm run deploy:local
```
Deployment addresses are written to `contracts/deployments/31337.json`.

### Sepolia Testnet
1. Copy `.env.example` values into `contracts/.env` and set `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` (funded with Sepolia ETH).
2. Optionally set `SUPPORTED_TOKENS` to a comma-separated list of curated ERC-20 addresses (non-rebasing, standard ERC-20).
3. Run:
```bash
cd contracts
npm run build
npm run deploy:sepolia
```
4. Copy the output addresses (`productionFactory`, `productionLegacyManager`, `demoFactory`, `demoLegacyManager`) into `backend/.env` and `frontend/.env`.

## 3. ABI Synchronization
Whenever `shared/constants/abi.json` or contracts change:
```bash
npm run sync:abi
npm run check:abi
```

## 4. Backend Setup
```bash
cd backend
npm run prisma:generate
npm run prisma:deploy
npm run build
npm run start
```
The backend exposes `/health`, `/ready`, `/auth/*`, `/vaults/*`, `/notifications/*`, and `/legacy/*`.
The indexer and pg-boss notification scheduler start automatically when `DATABASE_URL` and `RPC_URL` are configured.

## 5. Frontend Setup
```bash
cd frontend
npm run build
npm run dev   # or preview / serve dist/
```

## 6. Security Reminders
- Never commit `.env` files, private keys, or seed phrases.
- Never place pinning-service API secrets in `VITE_*` variables (they are bundled into browser JS).
- Do not deploy to mainnet without an independent smart-contract security audit.
