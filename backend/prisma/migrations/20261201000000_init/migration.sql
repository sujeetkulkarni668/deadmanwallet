-- Hand-written to match prisma/schema.prisma. After installing dependencies, run `npx prisma migrate diff` or
-- `npx prisma migrate dev` once to confirm there is no drift, and replace this file with the generated one if there is.

-- CreateTable
CREATE TABLE "WalletIdentity" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WalletIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "csrfToken" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "nonce" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("nonce")
);

-- CreateTable
CREATE TABLE "Vault" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "factoryAddress" TEXT NOT NULL,
    "ownerAddress" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "label" TEXT,
    "createdBlock" BIGINT NOT NULL,
    "createdTxHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Vault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BeneficiaryLabel" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BeneficiaryLabel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "email" TEXT,
    "emailVerifiedAt" TIMESTAMP(3),
    "enableReminders" BOOLEAN NOT NULL DEFAULT true,
    "enableLifecycle" BOOLEAN NOT NULL DEFAULT true,
    "enableClaims" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexedEvent" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockHash" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "emitter" TEXT NOT NULL,
    "vaultAddress" TEXT,
    "name" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "blockTimestamp" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IndexedEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexerCheckpoint" (
    "name" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "lastProcessedBlock" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IndexerCheckpoint_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "IndexedBlock" (
    "chainId" INTEGER NOT NULL,
    "number" BIGINT NOT NULL,
    "hash" TEXT NOT NULL,
    "parentHash" TEXT NOT NULL,
    CONSTRAINT "IndexedBlock_pkey" PRIMARY KEY ("chainId","number")
);

-- CreateTable
CREATE TABLE "ReorgLog" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "forkPoint" BIGINT NOT NULL,
    "previousCheckpoint" BIGINT NOT NULL,
    "depth" INTEGER NOT NULL,
    CONSTRAINT "ReorgLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyMetadata" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "commitment" TEXT NOT NULL,
    "manifestHash" TEXT,
    "label" TEXT,
    "createdBlock" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LegacyMetadata_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WalletIdentity_address_key" ON "WalletIdentity"("address");
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "Session_walletId_idx" ON "Session"("walletId");
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");
CREATE INDEX "AuthNonce_expiresAt_idx" ON "AuthNonce"("expiresAt");
CREATE INDEX "Vault_ownerAddress_idx" ON "Vault"("ownerAddress");
CREATE INDEX "Vault_createdBlock_idx" ON "Vault"("createdBlock");
CREATE UNIQUE INDEX "Vault_chainId_address_key" ON "Vault"("chainId", "address");
CREATE UNIQUE INDEX "BeneficiaryLabel_vaultId_address_key" ON "BeneficiaryLabel"("vaultId", "address");
CREATE UNIQUE INDEX "NotificationPreference_walletId_key" ON "NotificationPreference"("walletId");
CREATE UNIQUE INDEX "EmailVerification_tokenHash_key" ON "EmailVerification"("tokenHash");
CREATE INDEX "EmailVerification_walletId_idx" ON "EmailVerification"("walletId");
CREATE INDEX "NotificationLog_status_idx" ON "NotificationLog"("status");
CREATE UNIQUE INDEX "NotificationLog_walletId_vaultId_kind_dedupeKey_key" ON "NotificationLog"("walletId", "vaultId", "kind", "dedupeKey");
CREATE INDEX "IndexedEvent_vaultAddress_blockNumber_idx" ON "IndexedEvent"("vaultAddress", "blockNumber");
CREATE INDEX "IndexedEvent_chainId_blockNumber_idx" ON "IndexedEvent"("chainId", "blockNumber");
CREATE UNIQUE INDEX "IndexedEvent_chainId_txHash_logIndex_key" ON "IndexedEvent"("chainId", "txHash", "logIndex");
CREATE UNIQUE INDEX "LegacyMetadata_vaultId_sequence_key" ON "LegacyMetadata"("vaultId", "sequence");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "WalletIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BeneficiaryLabel" ADD CONSTRAINT "BeneficiaryLabel_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "WalletIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVerification" ADD CONSTRAINT "EmailVerification_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "WalletIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "WalletIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LegacyMetadata" ADD CONSTRAINT "LegacyMetadata_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;
