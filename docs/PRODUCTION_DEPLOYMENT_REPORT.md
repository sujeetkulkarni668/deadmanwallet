# DeadMan's Wallet — Production Deployment Report

> **Status:** Codebase, serverless architecture, Supabase RLS/Cron SQL, Pinata IPFS proxy, and all automated tests are **COMPLETE & PASSING**. Live public deployment to Vercel, Supabase, and Pinata is **PAUSED AT CREDENTIAL AUTHORIZATION**.

## 1. Final Architecture
- **Frontend:** Vercel Hobby (`vercel.json` → `frontend/dist`, SPA rewrites, security headers)
- **Backend API & Cron Worker:** Vercel Serverless Functions (`api/index.ts` wrapping Express `createApp` + `/api/cron/tick` + `/api/ipfs/*`)
- **Database & Scheduled Trigger:** Supabase PostgreSQL + Prisma ORM + Row Level Security + `pg_cron` (`supabase/migrations/20261219000001_supabase_rls_and_cron.sql`)
- **Blockchain & RPC:** Ethereum Sepolia (`11155111`) via Alchemy (`INDEXER_BATCH_SIZE=10`)
- **Persistent IPFS Pinning:** Pinata (free tier) via server-side ciphertext-only proxy (`/api/ipfs/api/v0/add` & `/api/ipfs/ipfs/:cid`)

## 2. Deployed Sepolia Contracts (`11155111`)
- **ProductionVaultFactory:** `0x761a58D938C7a2aB5da62e4D5d26D76bc828c534` (Etherscan Verified)
- **InheritanceVault (Prod Impl):** `0x9CdAfF612AbAB396c4D2f27300680253889e4773` (Etherscan Verified)
- **LegacyManager (Prod):** `0x94514240D5256e29EB82eAf1EcF5990F2609b7A2` (Etherscan Verified)
- **DemoVaultFactory:** `0x96F46Fe0dEE330c41a5d22f4831247167D5438F9` (Etherscan Verified)
- **LegacyManager (Demo):** `0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733` (Etherscan Verified)
- **Live Test Vault:** `0x17091071061F80061558e7213832DB4DF59129ab`

## 3. Automated Test & Verification Results (Pre-Public-Deploy)
| Suite / Check | Status | Details |
|---|---|---|
| `npm run check:abi` | **PASS** | 118 vault, 15 factory, 11 legacy ABI entries verified |
| `npm run build` | **PASS** | Contracts (`solc 0.8.34`), Backend (`tsc`), Frontend (`tsc --noEmit && vite build`) |
| `npm run test:contracts` | **PASS** | 172 Solidity + 2 Hardhat Mocha E2E tests, size check, 5 static checks |
| `npm run test:backend` | **PASS** | 9 files, 51 tests passing (including `/cron/tick` and `/ipfs/*`) |
| `npm run test:frontend` | **PASS** | 10 files, 85 tests passing |
| Public Vercel + Supabase + Pinata deploy | **NOT VERIFIED** | Waiting for Vercel, Supabase, and Pinata tokens |
