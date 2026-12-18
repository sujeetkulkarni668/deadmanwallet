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
  guardianCount: number;
  guardianConfigValid: boolean;
  tokens: { symbol: string; allowlisted: boolean; status: number }[];
}

/** Plain-language list of things the owner (or anyone reviewing the vault) should know right now. */
export function securityWarnings(i: WarningInput): SecurityWarning[] {
  const w: SecurityWarning[] = [];

  if (!i.verified) w.push({ level: "critical", title: "Unrecognised vault", detail: "This vault was not created by a factory this app recognises. It may have weaker rules or malicious behaviour. Do not deposit assets." });
  if (i.profile === "DEMO") w.push({ level: "warning", title: "Demo vault", detail: "Timings are measured in minutes. This is a demonstration configuration, not a production security setup." });

  const total = i.beneficiaryBps.reduce((a, b) => a + b, 0);
  if (i.beneficiaryBps.length === 0 && !i.executed) w.push({ level: "warning", title: "No beneficiaries", detail: "A vault without beneficiaries cannot be finalized. Nothing will ever be paid out." });
  if (i.beneficiaryBps.length > 0 && total !== 10_000) w.push({ level: "critical", title: "Allocations do not total 100%", detail: "The contract should make this impossible. Do not rely on this vault and investigate." });

  if (i.guardianCount === 0 && !i.executed) w.push({ level: "warning", title: "No guardians", detail: "Guardian quorum can never be reached, so the vault can never become claimable. Your assets stay under your control, and nothing will be inherited." });
  if (i.guardianCount > 0 && !i.guardianConfigValid) w.push({ level: "critical", title: "Invalid guardian configuration", detail: "Approvals are not possible. The contract should make this impossible." });

  for (const t of i.tokens) {
    if (t.status === 2) w.push({ level: "critical", title: `${t.symbol} failed its snapshot`, detail: "This token did not answer its balance check at finalization. Its balance in the vault is permanently stranded." });
  }
  if (!i.executed && i.tokens.filter((t) => t.allowlisted).length === 0) w.push({ level: "info", title: "Only ETH is accounted for", detail: "No ERC-20 token is allowlisted. Tokens sent to the vault directly will not be snapshotted or claimable." });

  switch (i.stage) {
    case STAGE.WARNING: w.push({ level: "warning", title: "Check-in due soon", detail: "The owner should check in before the deadline." }); break;
    case STAGE.GRACE_PERIOD: w.push({ level: "critical", title: "Check-in deadline missed", detail: "The owner can still restore the vault with a check-in. Guardians cannot act until the grace period ends." }); break;
    case STAGE.GUARDIAN_REVIEW: w.push({ level: "critical", title: "Guardian review is open", detail: "Guardians may now approve. The owner can still check in or cancel." }); break;
    case STAGE.FINAL_CHALLENGE: w.push({ level: "critical", title: "Final challenge in progress", detail: "Guardian quorum was reached. The owner's last chance to check in or cancel." }); break;
    case STAGE.CLAIMABLE: w.push({ level: "critical", title: "Vault can be finalized by anyone", detail: "Finalization cannot be undone. A recovery transaction and a finalize transaction race: the first one mined wins." }); break;
    case STAGE.EXECUTED: w.push({ level: "info", title: "Vault executed", detail: "Allocations are frozen at the snapshot. Beneficiaries claim from it." }); break;
    default: break;
  }
  return w;
}

/** What this protocol cannot do. Shown in the Security Center so nobody has to discover it by accident. */
export const KNOWN_LIMITATIONS: string[] = [
  "Inactivity is not proof of death, incapacity or consent. This is programmable succession, not a legally valid will.",
  "If the owner is alive but loses their wallet key, the protocol cannot recover it, and the assets may pass to the beneficiaries.",
  "Guardians who collude while the owner is unable to act can complete the process. Funds still go only to the configured beneficiaries.",
  "If too many guardians lose their keys, quorum becomes impossible and the vault can never become claimable.",
  "A beneficiary who loses their key before claiming loses that share.",
  "A token whose balance check fails at finalization is permanently excluded and its balance is stranded. Unusual or rebasing tokens need careful curation.",
  "The owner's recovery transaction can lose a race with a finalize transaction if it is delayed past the end of the challenge period.",
  "Digital Legacy has no key release: documents can only be opened with the recovery kit and its passphrase. Anyone who obtains both can read them.",
  "IPFS content stays available only while it is pinned.",
  "This software has not been independently audited.",
];
