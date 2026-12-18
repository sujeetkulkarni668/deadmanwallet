import { Router } from "express";
import type { ApiDeps } from "./deps.js";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { addressParam, beneficiaryLabelsBody, eventsQuery, labelBody } from "../validation/schemas.js";
import { findOwnedVault, findVaultOr404, serializeVault } from "../services/vaults.js";

export function vaultRoutes(d: ApiDeps): Router {
  const r = Router();

  /** Vaults owned by the signed-in wallet, as indexed from VaultCreated events. */
  r.get("/mine", requireAuth, asyncHandler(async (req, res) => {
    const rows = await d.db.vault.findMany({
      where: { chainId: d.env.CHAIN_ID, ownerAddress: req.auth!.address },
      orderBy: { createdBlock: "desc" },
    });
    res.json({ vaults: rows.map(serializeVault) });
  }));

  /** Public: indexed chain facts about one vault (no private labels). */
  r.get("/:address", asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    res.json({ vault: serializeVault(await findVaultOr404(d.db, d.env, address)) });
  }));

  /** Public: indexed contract events for one vault, newest first. These are chain data, not secrets. */
  r.get("/:address/events", asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const q = eventsQuery.parse(req.query);
    await findVaultOr404(d.db, d.env, address);
    const rows = await d.db.indexedEvent.findMany({
      where: { chainId: d.env.CHAIN_ID, vaultAddress: address, ...(q.before !== undefined ? { blockNumber: { lt: q.before } } : {}) },
      orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
      take: q.limit,
    });
    res.json({
      events: rows.map((e) => ({
        name: e.name, args: e.args, txHash: e.txHash, logIndex: e.logIndex,
        blockNumber: e.blockNumber.toString(), blockHash: e.blockHash, timestamp: e.blockTimestamp.toISOString(),
      })),
      nextBefore: rows.length === q.limit ? rows[rows.length - 1]!.blockNumber.toString() : null,
    });
  }));

  r.put("/:address/label", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const { label } = labelBody.parse(req.body);
    const vault = await findOwnedVault(d.db, d.env, req.auth!.address, address);
    const updated = await d.db.vault.update({ where: { id: vault.id }, data: { label } });
    res.json({ vault: serializeVault(updated) });
  }));

  /** Owner-only display names for beneficiaries. Purely cosmetic; allocations live on-chain. */
  r.get("/:address/beneficiary-labels", requireAuth, asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const vault = await findOwnedVault(d.db, d.env, req.auth!.address, address);
    const rows = await d.db.beneficiaryLabel.findMany({ where: { vaultId: vault.id } });
    res.json({ labels: rows.map((l) => ({ address: l.address, displayName: l.displayName })) });
  }));

  r.put("/:address/beneficiary-labels", requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const { address } = addressParam.parse(req.params);
    const { labels } = beneficiaryLabelsBody.parse(req.body);
    const vault = await findOwnedVault(d.db, d.env, req.auth!.address, address);
    await d.db.$transaction([
      d.db.beneficiaryLabel.deleteMany({ where: { vaultId: vault.id } }),
      d.db.beneficiaryLabel.createMany({ data: labels.map((l) => ({ vaultId: vault.id, address: l.address, displayName: l.displayName })) }),
    ]);
    res.json({ labels });
  }));

  return r;
}
