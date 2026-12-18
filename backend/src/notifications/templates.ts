import type { NotificationKind, Role } from "./planner.js";

export interface EmailContext {
  vault: string;
  profile: "PRODUCTION" | "DEMO";
  appBaseUrl: string;
  role: Role;
}

const FOOTER =
  "\n\n---\nDeadMan's Wallet is programmable digital succession. Inactivity is not proof of death or incapacity, " +
  "and this is not a legal will. This message is a best-effort courtesy: the smart contract, not this e-mail, " +
  "decides what happens. Never share your seed phrase or private key with anyone, including us.";

function body(kind: NotificationKind, role: Role): { subject: string; lines: string[] } {
  switch (kind) {
    case "CHECKIN_REMINDER":
      return { subject: "Check-in reminder", lines: ["Your vault's warning window is approaching. Checking in resets the timer."] };
    case "WARNING_STARTED":
      return { subject: "Warning: check-in due soon", lines: ["Your vault is in its warning period. Check in before the deadline to stay in control."] };
    case "GRACE_STARTED":
      return { subject: "Check-in deadline missed (grace period)", lines: ["The check-in deadline has passed and the grace period has started. A check-in now restores the vault immediately."] };
    case "GUARDIAN_REVIEW_STARTED":
      return role === "guardian"
        ? { subject: "Guardian review has opened", lines: ["The grace period ended without a check-in. Guardians may now approve the inheritance review. You can only approve; you cannot move any assets. Approve only if you have good reason to believe the owner cannot act."] }
        : { subject: "Guardian review has opened", lines: ["The grace period ended. Guardians may now approve the review. You can still check in or cancel to stop the process."] };
    case "FINAL_CHALLENGE_STARTED":
      return { subject: "Final challenge period started", lines: ["Guardian quorum was reached. The owner can still check in or cancel until the challenge period ends and the vault is finalized."] };
    case "CHALLENGE_MIDPOINT":
      return { subject: "Final challenge: halfway", lines: ["Half of the final challenge period has passed. The owner can still check in or cancel."] };
    case "CHALLENGE_FINAL_QUARTER":
      return { subject: "Final challenge: last quarter", lines: ["The final quarter of the challenge period has begun. After it ends, anyone can finalize the vault, and finalization cannot be undone. If a recovery transaction is pending, it may lose that race."] };
    case "CLAIMABLE":
      return { subject: "Vault is now claimable", lines: ["The challenge period has ended. Anyone may finalize the vault. Until finalization the owner can still recover. Finalization is irreversible."] };
    case "EXECUTED":
      return { subject: "Vault has been executed", lines: ["The vault was finalized. Allocations are fixed from the on-chain snapshot and cannot be changed."] };
    case "CLAIMS_AVAILABLE":
      return { subject: "You can claim your allocation", lines: ["The vault was finalized and your claim is available. Claims are made from your own wallet, one per asset."] };
  }
}

export function renderEmail(kind: NotificationKind, ctx: EmailContext): { subject: string; text: string } {
  const b = body(kind, ctx.role);
  const prefix = ctx.profile === "DEMO" ? "[DEMO] " : "";
  const link = `${ctx.appBaseUrl.replace(/\/$/, "")}/vault/${ctx.vault}`;
  const profileLine = ctx.profile === "DEMO" ? "\nThis is a DEMO vault with test timings. It is not a production configuration." : "";
  return {
    subject: `${prefix}${b.subject}`,
    text: `${b.lines.join("\n")}${profileLine}\n\nVault: ${ctx.vault}\nOpen: ${link}${FOOTER}`,
  };
}
