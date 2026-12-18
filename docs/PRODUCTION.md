# Production & Vercel Deployment Guide

## 1. Production Architecture Split

DeadMan's Wallet separates static/client-side Web3 presentation from persistent stateful services:

| Component | Hosting Target | Why |
|---|---|---|
| **Frontend (`frontend/`)** | **Vercel** (Static Vite SPA) | Pure client-side React + `ethers` v6 + MetaMask + WebCrypto/Argon2id. No server secrets. |
| **Smart Contracts (`contracts/`)** | **Ethereum Sepolia (`11155111`)** | Already deployed & Etherscan-verified. Authoritative for ownership, balances, lifecycle, and claims. |
| **Backend API, Indexer & Scheduler (`backend/`)** | **Persistent Node.js Host** (Railway / Render / Fly.io via `backend/Dockerfile`) | Runs long-lived Sepolia event polling, `pg-boss` job queues, and Express API. *Cannot run in Vercel Serverless Functions.* |
| **PostgreSQL (`16+`)** | **Managed PostgreSQL** (Neon / Supabase / Railway Postgres) | Stores SIWE sessions, `pg-boss` queues, indexed events, and notification preferences. |
| **IPFS Storage** | **Kubo Node / Pinning Proxy** (Self-hosted Kubo or Pinata/Web3.Storage proxy) | Stores client-encrypted Digital Legacy ciphertext only. Never put pinning secrets in `VITE_*` variables. |

---

## 2. Vercel Frontend Deployment

1. Import the repository into **Vercel**.
2. Keep **Root Directory** as `.` (uses root [vercel.json](../vercel.json)) OR set **Root Directory** to `frontend` (uses [frontend/vercel.json](../frontend/vercel.json)). Both configure SPA rewrites (`/(.*) -> /index.html`) and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
3. Set the following **Production Environment Variables** in Vercel:

| Variable | Value |
|---|---|
| `VITE_CHAIN_ID` | `11155111` |
| `VITE_RPC_URL` | Your Sepolia RPC URL (e.g. Alchemy Sepolia HTTPS endpoint) |
| `VITE_API_URL` | Your public HTTPS backend URL (e.g. `https://api.deadmanswallet.example.com`) |
| `VITE_EXPLORER_URL` | `https://sepolia.etherscan.io` |
| `VITE_PRODUCTION_FACTORY` | `0x761a58D938C7a2aB5da62e4D5d26D76bc828c534` |
| `VITE_PRODUCTION_REGISTRY` | `0x94514240D5256e29EB82eAf1EcF5990F2609b7A2` |
| `VITE_DEMO_FACTORY` | `0x96F46Fe0dEE330c41a5d22f4831247167D5438F9` |
| `VITE_DEMO_REGISTRY` | `0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733` |
| `VITE_IPFS_API_URL` | Your public HTTPS IPFS Kubo API / pinning proxy URL |
| `VITE_IPFS_GATEWAY_URL` | Your public HTTPS IPFS gateway URL |

> **Security:** Never place `DEPLOYER_PRIVATE_KEY`, `DATABASE_URL`, `SMTP_PASS`, `RELAYER_PRIVATE_KEY`, or pinning API secrets in any `VITE_*` variable.

---

## 3. Backend Persistent Deployment (`backend/Dockerfile`)

Deploy `backend/` to Railway, Render, Fly.io, or any Docker host using `backend/Dockerfile`.

Required production environment variables:
- `NODE_ENV=production`
- `PORT=3001`
- `DATABASE_URL` (PostgreSQL connection string)
- `ALLOWED_ORIGIN` (exact Vercel frontend origin, e.g. `https://deadmans-wallet.vercel.app`)
- `APP_BASE_URL` (same Vercel frontend origin, used in email verification links)
- `SIWE_DOMAIN` (exact Vercel hostname, e.g. `deadmans-wallet.vercel.app`)
- `CHAIN_ID=11155111`
- `RPC_URL` (Sepolia RPC URL)
- `FACTORY_ADDRESSES=0x761a58D938C7a2aB5da62e4D5d26D76bc828c534,0x96F46Fe0dEE330c41a5d22f4831247167D5438F9`
- `LEGACY_REGISTRY_ADDRESSES=0x94514240D5256e29EB82eAf1EcF5990F2609b7A2,0x8A152e1cB6C2aF7b55F282479cE27b5DB3e52733`
- `START_BLOCK=12365079`
- `INDEXER_BATCH_SIZE=10` (use `10` for Alchemy Free tier; increase on paid RPC tiers)
- `ENABLE_INDEXER=true`
- `ENABLE_SCHEDULER=true`
- Optional SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`

In `NODE_ENV=production`, Express enables `trust proxy` (`1`) and sets `SameSite=None; Secure` cookies so SIWE sessions and CSRF tokens work across the Vercel frontend origin and the external backend origin.
