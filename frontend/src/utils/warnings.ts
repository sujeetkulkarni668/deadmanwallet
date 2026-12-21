import { STAGE } from "./stage";

export type WarningLevel = "info" | "warning" | "critical";

export interface SecurityWarning {
  level: WarningLevel;
  title: string;
  detail: string;
}

export interface WarningInput {
  verified: boolean;
  profile: string;
  stage: number;
  executed: boolean;
  beneficiaryBps: number[];
  tokens: { symbol: string; allowlisted: boolean; status: number }[];
}

export function securityWarnings(i: WarningInput): SecurityWarning[] {
  const w: SecurityWarning[] = [];

  if (!i.verified) w.push({ level: "critical", title: "Unrecognised vault", detail: "This vault was not created by a contract this app recognises." });
  if (i.profile === "DEMO") w.push({ level: "warning", title: "Demo vault", detail: "Timings are measured in minutes. This is a test configuration." });

  const total = i.beneficiaryBps.reduce((a, b) => a + b, 0);
  if (i.beneficiaryBps.length === 0 && !i.executed) w.push({ level: "warning", title: "No beneficiaries", detail: "A vault without beneficiaries cannot be claimed." });
  if (i.beneficiaryBps.length > 0 && total !== 10_000) w.push({ level: "critical", title: "Allocations do not total 100%", detail: "Allocations must sum to 10,000 bps." });

  switch (i.stage) {
    case STAGE.WARNING: w.push({ level: "warning", title: "Check-in due soon", detail: "The owner should check in before the deadline." }); break;
    case STAGE.GRACE_PERIOD: w.push({ level: "critical", title: "Check-in deadline missed", detail: "The owner can still restore the vault with a check-in. Beneficiaries cannot claim until the grace period ends." }); break;
    case STAGE.CLAIMABLE: w.push({ level: "critical", title: "Vault is claimable", detail: "Any listed beneficiary can claim their share now. Until the first claim is mined, the owner can still check in." }); break;
    case STAGE.EXECUTED: w.push({ level: "info", title: "Vault executed", detail: "Allocations are frozen at the snapshot. Beneficiaries claim from it." }); break;
    default: break;
  }
  return w;
}

export const KNOWN_LIMITATIONS: string[] = [
  "Inactivity is not proof of death, incapacity or consent. This is programmable succession, not a legally valid will.",
  "If the owner is alive but loses their wallet key, the protocol cannot recover it, and the assets may pass to the beneficiaries.",
  "A beneficiary who loses their key before claiming loses that share.",
  "This software has not been independently audited.",
];
