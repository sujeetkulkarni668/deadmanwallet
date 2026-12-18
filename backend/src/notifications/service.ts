import type { Provider } from "ethers";
import type { Logger } from "pino";
import { Prisma } from "@prisma/client";
import type { Db } from "../database/prisma.js";
import type { Env } from "../config/env.js";
import { readVaultState, type VaultState } from "../chain/vaultReader.js";
import type { Mailer } from "./email.js";
import { planNotifications, type Category, type NotificationKind, type Planned, type Role } from "./planner.js";
import { renderEmail } from "./templates.js";

export type Enqueue = (logId: string) => Promise<void>;

/**
 * Creates and delivers best-effort e-mail notifications. It only READS the chain. It never changes contract state,
 * never decides who is entitled to anything, and a failure here has no effect on any vault.
 */
export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly provider: Provider,
    private readonly env: Env,
    private readonly mailer: Mailer,
    private readonly enqueue: Enqueue,
    private readonly log: Logger,
  ) {}

  /** Plans due notifications for every known vault and queues one idempotent job per (wallet, vault, kind, cycle). */
  async reconcile(nowMs = Date.now()): Promise<{ vaults: number; queued: number }> {
    const vaults = await this.db.vault.findMany({ where: { chainId: this.env.CHAIN_ID } });
    let queued = 0;
    for (const vault of vaults) {
      let state: VaultState;
      try {
        state = await readVaultState(this.provider, vault.address);
      } catch (err) {
        this.log.warn({ err, vault: vault.address }, "could not read vault state; skipping");
        continue;
      }
      const planned = planNotifications(state, Math.floor(nowMs / 1000));
      if (planned.length === 0) continue;
      queued += await this.queueFor(vault.id, vault.address, state, planned);
    }
    return { vaults: vaults.length, queued };
  }

  private async queueFor(vaultId: string, vaultAddress: string, state: VaultState, planned: Planned[]): Promise<number> {
    const roleOf = new Map<string, Role>();
    roleOf.set(state.owner, "owner");
    for (const g of state.guardians) roleOf.set(g, "guardian");
    for (const b of state.beneficiaries) roleOf.set(b, "beneficiary");

    const wallets = await this.db.walletIdentity.findMany({
      where: { address: { in: [...roleOf.keys()] } },
      include: { preference: true },
    });

    let count = 0;
    for (const wallet of wallets) {
      const role = roleOf.get(wallet.address);
      const pref = wallet.preference;
      if (!role || !pref?.email || !pref.emailVerifiedAt) continue;

      for (const p of planned) {
        if (!p.audience.includes(role) || !this.allowed(pref, p.category)) continue;
        try {
          const row = await this.db.notificationLog.create({
            data: { walletId: wallet.id, vaultId, kind: p.kind, dedupeKey: p.dedupeKey },
          });
          await this.enqueue(row.id);
          count++;
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue; // already queued: duplicate prevention
          throw err;
        }
      }
    }
    void vaultAddress;
    return count;
  }

  private allowed(pref: { enableReminders: boolean; enableLifecycle: boolean; enableClaims: boolean }, c: Category): boolean {
    return c === "reminders" ? pref.enableReminders : c === "lifecycle" ? pref.enableLifecycle : pref.enableClaims;
  }

  /**
   * Sends one queued notification. Re-checks the chain first so a message that became stale (for example the owner
   * checked in meanwhile) is dropped instead of sent. Throws on delivery failure so the job queue retries it.
   */
  async deliver(logId: string, nowMs = Date.now()): Promise<void> {
    const row = await this.db.notificationLog.findUnique({
      where: { id: logId },
      include: { wallet: { include: { preference: true } }, vault: true },
    });
    if (!row || row.status === "SENT" || row.status === "SKIPPED") return;

    const pref = row.wallet.preference;
    if (!pref?.email || !pref.emailVerifiedAt) return this.finish(row.id, "SKIPPED", "no verified e-mail");

    const state = await readVaultState(this.provider, row.vault.address);
    const role: Role | undefined =
      state.owner === row.wallet.address ? "owner"
      : state.guardians.includes(row.wallet.address) ? "guardian"
      : state.beneficiaries.includes(row.wallet.address) ? "beneficiary"
      : undefined;
    const stillDue = planNotifications(state, Math.floor(nowMs / 1000)).some(
      (p) => p.kind === row.kind && p.dedupeKey === row.dedupeKey && role !== undefined && p.audience.includes(role),
    );
    if (!role || !stillDue) return this.finish(row.id, "SKIPPED", "no longer relevant");

    const mail = renderEmail(row.kind as NotificationKind, {
      vault: row.vault.address,
      profile: row.vault.profile === "DEMO" ? "DEMO" : "PRODUCTION",
      appBaseUrl: this.env.APP_BASE_URL,
      role,
    });

    try {
      const result = await this.mailer.send(pref.email, mail.subject, mail.text);
      if (result === "skipped") return this.finish(row.id, "SKIPPED", "SMTP not configured");
      await this.db.notificationLog.update({
        where: { id: row.id },
        data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
      });
    } catch (err) {
      await this.db.notificationLog.update({
        where: { id: row.id },
        data: { status: "FAILED", attempts: { increment: 1 }, lastError: String((err as Error).message).slice(0, 500) },
      });
      throw err;
    }
  }

  private async finish(id: string, status: "SKIPPED", reason: string): Promise<void> {
    await this.db.notificationLog.update({ where: { id }, data: { status, lastError: reason } });
  }
}
