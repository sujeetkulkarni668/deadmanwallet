-- ============================================================================
-- DeadMan's Wallet — Supabase Row Level Security (RLS) & pg_cron Setup
-- Run after Prisma initial migration (`20261201000000_init`).
-- ============================================================================

-- 1. Lock down all Prisma-managed tables against direct Supabase PostgREST (anon / authenticated) access.
--    Prisma connects as `postgres` / `service_role` which bypasses RLS.
ALTER TABLE "WalletIdentity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuthNonce" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Vault" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BeneficiaryLabel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationPreference" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailVerification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IndexedEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IndexerCheckpoint" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IndexedBlock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReorgLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LegacyMetadata" ENABLE ROW LEVEL SECURITY;

-- Public read-only chain-derived tables (optional if using PostgREST; Express API remains primary):
CREATE POLICY "Allow public read of Vault" ON "Vault" FOR SELECT USING (true);
CREATE POLICY "Allow public read of IndexedEvent" ON "IndexedEvent" FOR SELECT USING (true);

-- 2. Enable pg_cron & pg_net for continuous 1-minute Sepolia indexing and notification delivery.
--    After deploying to Vercel, replace <VERCEL_APP_URL> and <CRON_SECRET> and run:
--
--    CREATE EXTENSION IF NOT EXISTS pg_cron;
--    CREATE EXTENSION IF NOT EXISTS pg_net;
--    SELECT cron.schedule(
--      'deadmans-wallet-indexer',
--      '* * * * *',
--      $$
--      SELECT net.http_post(
--        url := 'https://<VERCEL_APP_URL>/api/cron/tick',
--        headers := '{"Authorization": "Bearer <CRON_SECRET>", "Content-Type": "application/json"}'::jsonb,
--        body := '{}'::jsonb
--      );
--      $$
--    );
