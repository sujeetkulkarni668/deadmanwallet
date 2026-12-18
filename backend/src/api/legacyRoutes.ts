import { Router } from "express";
import { Contract } from "ethers";
import type { ApiDeps } from "./deps.js";
import { asyncHandler, HttpError } from "../middleware/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { addressParam, legacyMetadataBody } from "../validation/schemas.js";
import { findOwnedVault } from "../services/vaults.js";
import { factoryPairs } from "../config/env.js";
import { LEGACY_ABI } from "../chain/abi.generated.js";

interface LegacyView {
  verify(vault: string, sequence: bigint, version: number, manifestHash: string): Promise<boolean>;
}

/**
 * Non-secret Digital Legacy metadata only: sequence, label, commitment and manifest hash. The backend never receives
 * plaintext, keys, passphrases, recovery kits or IPFS CIDs, and it stores none.
 */
export function legacyRoutes(d: ApiDeps): Router {
  const r = Router();

  r.get("/:address", requireAuth, asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const vault = await findOwnedVault(d.db, d.env, req.auth!.address, address);
    const rows = await d.db.legacyMetadata.findMany({ where: { vaultId: vault.id }, orderBy: { sequence: "asc" } });
    res.json({
      items: rows.map((m) => ({ sequence: m.sequence, commitment: m.commitment, manifestHash: m.manifestHash, label: m.label, createdBlock: m.createdBlock.toString() })),
    });
  }));

  r.post("/:address/metadata", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const body = legacyMetadataBody.parse(req.body);
    const vault = await findOwnedVault(d.db, d.env, req.auth!.address, address);

    const registry = factoryPairs(d.env).find((p) => p.factory === vault.factoryAddress)?.registry;
    if (!registry) throw new HttpError(409, "legacy_disabled", "No legacy registry is configured for this vault's factory");

    const row = await d.db.legacyMetadata.findUnique({ where: { vaultId_sequence: { vaultId: vault.id, sequence: body.sequence } } });
    if (!row) throw new HttpError(409, "not_indexed", "That commitment has not been indexed yet; try again shortly");

    // The chain decides: the manifest hash is stored only if it reproduces the on-chain commitment.
    const contract = new Contract(registry, LEGACY_ABI, d.provider) as unknown as LegacyView;
    const ok = await contract.verify(vault.address, BigInt(body.sequence), 1, body.manifestHash);
    if (!ok) throw new HttpError(422, "commitment_mismatch", "The manifest hash does not match the on-chain commitment");

    const updated = await d.db.legacyMetadata.update({
      where: { id: row.id },
      data: { manifestHash: body.manifestHash, ...(body.label ? { label: body.label } : {}) },
    });
    res.json({ sequence: updated.sequence, manifestHash: updated.manifestHash, label: updated.label });
  }));

  return r;
}
