import { shortAddress } from "./format";
import { STAGE_LABEL } from "./stage";

/** Plain-language history. Dependency-free so it can be tested without a browser or a chain. */

export type EventCategory = "deposit" | "withdrawal" | "check-in" | "guardian" | "execution" | "configuration" | "other";

export interface HistoryEvent {
  name: string;
  args: Record<string, unknown>;
  txHash: string;
  logIndex: number;
  blockNumber: number;
  /** Unix seconds, or null if unknown. */
  timestamp: number | null;
}

const s = (v: unknown): string => (typeof v === "string" || typeof v === "number" || typeof v === "bigint" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ZERO = "0x0000000000000000000000000000000000000000";
const stageLabel = (v: unknown): string => STAGE_LABEL[Number(s(v))] ?? "unknown";
const asset = (v: unknown): string => (s(v).toLowerCase() === ZERO ? "ETH" : `token ${shortAddress(s(v))}`);

export function categoryOf(name: string): EventCategory {
  switch (name) {
    case "Deposited": return "deposit";
    case "Withdrawn": return "withdrawal";
    case "CheckedIn":
    case "InheritanceCancelled": return "check-in";
    case "GuardianApproved":
    case "QuorumReached": return "guardian";
    case "Finalized":
    case "TokenSnapshot":
    case "Claimed": return "execution";
    case "VaultInitialized":
    case "TimingsSet":
    case "BeneficiariesSet":
    case "GuardiansSet":
    case "TokenAdded":
    case "TokenRemoved":
    case "StageAdvanced":
    case "LegacyCommitted": return "configuration";
    default: return "other";
  }
}

export function describeEvent(e: Pick<HistoryEvent, "name" | "args">): string {
  const a = e.args;
  switch (e.name) {
    case "VaultInitialized": return "Vault created";
    case "CheckedIn": return "The owner checked in. The timer and any guardian votes were reset.";
    case "InheritanceCancelled": return `The owner cancelled the inheritance process (it was in the ${stageLabel(a.fromStage).toLowerCase()} stage).`;
    case "TimingsSet": return "Timings were updated and the check-in timer restarted.";
    case "BeneficiariesSet": return `Beneficiaries updated (${list(a.accounts).length} ${list(a.accounts).length === 1 ? "beneficiary" : "beneficiaries"}).`;
    case "GuardiansSet": return list(a.members).length === 0 ? "Guardians cleared." : `Guardians updated (${list(a.members).length} guardians, ${s(a.newThreshold)} approvals required).`;
    case "GuardianApproved": return `Guardian ${shortAddress(s(a.guardian))} approved the review (${s(a.approvals)} approval${s(a.approvals) === "1" ? "" : "s"} this round).`;
    case "QuorumReached": return "Guardian quorum reached. The final challenge period began.";
    case "TokenAdded": return `Token ${shortAddress(s(a.token))} was allowlisted.`;
    case "TokenRemoved": return `Token ${shortAddress(s(a.token))} was removed from the allowlist.`;
    case "Deposited": return `${asset(a.asset)} deposited by ${shortAddress(s(a.from))}.`;
    case "Withdrawn": return `${asset(a.asset)} withdrawn by the owner.`;
    case "StageAdvanced": return `Recorded stage changed from ${stageLabel(a.from)} to ${stageLabel(a.to)}.`;
    case "Finalized": return "The vault was finalized. Balances were snapshotted. This cannot be undone.";
    case "TokenSnapshot": return s(a.status) === "2" ? `Token ${shortAddress(s(a.token))} failed its balance check and is permanently excluded.` : `Snapshot of token ${shortAddress(s(a.token))} recorded.`;
    case "Claimed": return `${shortAddress(s(a.beneficiary))} claimed ${asset(a.asset)}${s(a.recipient).toLowerCase() === s(a.beneficiary).toLowerCase() ? "" : ` to ${shortAddress(s(a.recipient))}`}.`;
    case "LegacyCommitted": return `Digital Legacy commitment #${s(a.sequence)} recorded.`;
    default: return e.name;
  }
}

/** Events a vault owner should look at first in the Security Center. */
export const SECURITY_EVENTS = new Set(["CheckedIn", "InheritanceCancelled", "GuardiansSet", "BeneficiariesSet", "TimingsSet", "GuardianApproved", "QuorumReached", "Finalized", "StageAdvanced", "Withdrawn"]);
