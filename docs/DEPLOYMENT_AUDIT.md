# DeadMan's Wallet — Production Deployment Audit

## 1. Existing Architecture Inventory

| Layer | Current Implementation | Production Target | Compatibility & Required Changes |
|---|---|---|---|
| **Frontend** | React 18 + Vite + TypeScript + Tailwind v3 + `ethers` v6 (`frontend/`) | Vercel Hobby (Static SPA) | Needs SPA rewrites (`vercel.json`), security headers, no `localhost` fallback in `PROD`, and relative `/api` proxy support. |
| **Backend API** | Express + TypeScript (`backend/src/app.ts`) | Vercel Functions (`api/index.ts`) | Express `createApp()` is stateless and compatible once wrapped in a Vercel serverless handler that strips `/api` and trusts proxy (`trust proxy: 1`). |
| **Database** | PostgreSQL + Prisma 6 (`backend/prisma/schema.prisma`) | Supabase PostgreSQL | Schema is compatible. Needs Supabase `DATABASE_URL` (pooler) + `DIRECT_URL` (migrations) and RLS policies locking down PostgREST `anon`/`authenticated` roles. |
| **Event Indexer** | `Indexer.run()` infinite `while` loop (`backend/src/indexer/indexer.ts`) | Scheduled `Indexer.tick()` via `POST /api/cron/tick` | `Indexer.tick()` is already idempotent and checkpointed. Replace infinite loop in serverless with a bounded `tick()` endpoint triggered every minute by Supabase `pg_cron` (`pg_net`). |
| **Job Scheduler** | `pg-boss` worker loop (`backend/src/scheduler/scheduler.ts`) | Inline/batch `NotificationService` in `/api/cron/tick` | `pg-boss` worker polling cannot run persistently on Vercel. Serverless cron runs `reconcile()` + delivers `QUEUED` `NotificationLog` rows directly with existing DB deduplication (`@@unique([walletId, vaultId, kind, dedupeKey])`). |
| **IPFS Storage** | Direct browser calls to local Kubo (`127.0.0.1:5001`) | Pinata (free tier) via backend proxy `/api/ipfs/*` | `PINATA_JWT` must stay server-side. Add `ipfsRoutes.ts` proxying encrypted ciphertext uploads to Pinata and reads from Pinata gateway. |
| **Blockchain / RPC** | Alchemy Sepolia (`11155111`) + deployed contracts | Same Alchemy Sepolia + deployed contracts | Alchemy Free tier limits `eth_getLogs` to 10 blocks/request (`INDEXER_BATCH_SIZE=10`). No contract redeployment needed. |

## 2. Localhost & Persistent-Process Dependencies Removed

1. **`frontend/src/contracts/config.ts`**: Removed `http://localhost:3001` fallback in production builds (`import.meta.env.PROD`).
2. **`backend/src/server.ts` long-running loops**: Preserved for local/Docker self-hosting, while adding serverless `api/index.ts` + `/cron/tick` for Vercel + Supabase.
3. **Local Kubo (`127.0.0.1:5001`)**: Replaced in production by server-side Pinata proxy (`/api/ipfs/*`) using `PINATA_JWT`.

## 3. Free-Tier Constraints Documented

- **Vercel Hobby**: 10s serverless execution timeout, 4.5 MB request body limit, max 1 Vercel Cron job/day (mitigated by using Supabase `pg_cron` + `pg_net` for 1-minute indexing).
- **Alchemy Free Tier**: `eth_getLogs` restricted to max 10 blocks per request (`INDEXER_BATCH_SIZE=10`, capped per cron tick to stay within 10s).
- **Supabase Free Tier**: 500 MB PostgreSQL, 2 projects, pauses after 7 days of zero database activity (mitigated by 1-minute `pg_cron` activity).
- **Pinata Free Tier**: 1 GB storage, 100 pinned files/month (sufficient for encrypted Digital Legacy manifests <= 4 MB).
