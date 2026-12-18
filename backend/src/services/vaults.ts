import type { Vault } from "@prisma/client";
import type { Db } from "../database/prisma.js";
import type { Env } from "../config/env.js";
import { HttpError } from "../middleware/errors.js";

/** JSON-safe view of a vault row (BigInt becomes a string). */
export function serializeVault(v: Vault) {
  return {
    address: v.address,
    chainId: v.chainId,
    factoryAddress: v.factoryAddress,
    ownerAddress: v.ownerAddress,
    profile: v.profile,
    label: v.label,
    createdBlock: v.createdBlock.toString(),
    createdTxHash: v.createdTxHash,
  };
}

export async function findVaultOr404(db: Db, env: Env, address: string): Promise<Vault> {
  const vault = await db.vault.findUnique({ where: { chainId_address: { chainId: env.CHAIN_ID, address } } });
  if (!vault) throw new HttpError(404, "vault_not_found", "Unknown vault");
  return vault;
}

/**
 * The owner of a vault is fixed on-chain at creation and recorded from the VaultCreated event. Only that wallet
 * (proven by the SIWE session) may edit the vault's off-chain metadata.
 */
export async function findOwnedVault(db: Db, env: Env, sessionAddress: string, address: string): Promise<Vault> {
  const vault = await findVaultOr404(db, env, address);
  if (vault.ownerAddress !== sessionAddress) throw new HttpError(403, "not_vault_owner", "Only the vault owner can do this");
  return vault;
}
