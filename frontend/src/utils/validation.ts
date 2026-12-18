import { DAY, isAddressLike, percentToBps, sameAddress, ZERO_ADDRESS } from "./format";

/**
 * Client-side mirrors of the contract rules, used to give instant feedback. The contract is the only authority:
 * passing these checks does not guarantee a transaction will succeed, and failing them is never bypassed by the UI.
 */

export const MAX_BENEFICIARIES = 10;
export const MAX_GUARDIANS = 7;
export const MIN_GUARDIANS = 3;
export const MIN_THRESHOLD = 2;
export const MAX_DURATION = 3650 * DAY;

export interface BeneficiaryRow {
  address: string;
  percent: string;
}

export interface BeneficiaryCheck {
  errors: string[];
  /** Basis points per row, in the same order, or null if any row is unusable. */
  bps: number[] | null;
  totalBps: number;
}

export function validateBeneficiaries(rows: BeneficiaryRow[], ctx: { owner: string; guardians: string[] }): BeneficiaryCheck {
  const errors: string[] = [];
  if (rows.length > MAX_BENEFICIARIES) errors.push(`At most ${MAX_BENEFICIARIES} beneficiaries.`);

  const seen = new Set<string>();
  const bps: number[] = [];
  let ok = true;
  rows.forEach((r, i) => {
    const n = i + 1;
    const addr = r.address.trim();
    if (!isAddressLike(addr)) { errors.push(`Row ${n}: not a valid address.`); ok = false; }
    else if (addr.toLowerCase() === ZERO_ADDRESS) { errors.push(`Row ${n}: the zero address is not allowed.`); ok = false; }
    else if (sameAddress(addr, ctx.owner)) { errors.push(`Row ${n}: the owner cannot be a beneficiary.`); ok = false; }
    else if (ctx.guardians.some((g) => sameAddress(g, addr))) { errors.push(`Row ${n}: a guardian cannot be a beneficiary.`); ok = false; }
    else if (seen.has(addr.toLowerCase())) { errors.push(`Row ${n}: duplicate address.`); ok = false; }
    seen.add(addr.toLowerCase());

    const v = percentToBps(r.percent);
    if (v === null) { errors.push(`Row ${n}: enter a percentage between 0.01 and 100 with at most two decimals.`); ok = false; }
    else bps.push(v);
  });

  const totalBps = bps.reduce((a, b) => a + b, 0);
  if (rows.length > 0 && ok && totalBps !== 10_000) errors.push(`Allocations must total exactly 100%. Currently ${(totalBps / 100).toFixed(2)}%.`);
  return { errors, bps: ok ? bps : null, totalBps };
}

export interface GuardianCheck {
  errors: string[];
}

export function validateGuardians(addresses: string[], threshold: number, ctx: { owner: string; beneficiaries: string[] }): GuardianCheck {
  const errors: string[] = [];
  const n = addresses.length;
  if (n === 0) {
    if (threshold !== 0) errors.push("An empty guardian set must use threshold 0.");
    return { errors };
  }
  if (n < MIN_GUARDIANS || n > MAX_GUARDIANS) errors.push(`Use ${MIN_GUARDIANS} to ${MAX_GUARDIANS} guardians, or none.`);
  if (!Number.isInteger(threshold) || threshold < MIN_THRESHOLD) errors.push(`The approval threshold must be at least ${MIN_THRESHOLD}.`);
  else if (threshold + 1 > n) errors.push("There must be at least one more guardian than the threshold, so one unavailable guardian cannot block the process.");

  const seen = new Set<string>();
  addresses.forEach((a, i) => {
    const row = i + 1;
    if (!isAddressLike(a)) errors.push(`Guardian ${row}: not a valid address.`);
    else if (a.toLowerCase() === ZERO_ADDRESS) errors.push(`Guardian ${row}: the zero address is not allowed.`);
    else if (sameAddress(a, ctx.owner)) errors.push(`Guardian ${row}: the owner cannot be a guardian.`);
    else if (ctx.beneficiaries.some((b) => sameAddress(b, a))) errors.push(`Guardian ${row}: a beneficiary cannot be a guardian.`);
    else if (seen.has(a.toLowerCase())) errors.push(`Guardian ${row}: duplicate address.`);
    seen.add(a.toLowerCase());
  });
  return { errors };
}

export interface TimingsSeconds {
  checkInInterval: number;
  warningWindow: number;
  gracePeriod: number;
  challengePeriod: number;
}

export interface BoundsSeconds {
  minInterval: number;
  minWarning: number;
  minGrace: number;
  minChallenge: number;
}

/** Same rules and order as the contract's TimingLib.validate. */
export function validateTimings(t: TimingsSeconds, b: BoundsSeconds): string[] {
  const e: string[] = [];
  if (!(t.checkInInterval > 0)) e.push("The check-in interval must be greater than zero.");
  if (!(t.warningWindow > 0)) e.push("The warning window must be greater than zero.");
  if (!(t.gracePeriod > 0)) e.push("The grace period must be greater than zero.");
  if (!(t.challengePeriod > 0)) e.push("The challenge period must be greater than zero.");
  if (t.warningWindow >= t.checkInInterval) e.push("The warning window must be shorter than the check-in interval.");
  if (t.checkInInterval < b.minInterval) e.push("The check-in interval is below the minimum for this profile.");
  if (t.warningWindow < b.minWarning) e.push("The warning window is below the minimum for this profile.");
  if (t.gracePeriod < b.minGrace) e.push("The grace period is below the minimum for this profile.");
  if (t.challengePeriod < b.minChallenge) e.push("The challenge period is below the minimum for this profile.");
  if (t.checkInInterval > MAX_DURATION) e.push("The check-in interval exceeds the 3650-day maximum.");
  if (t.gracePeriod > MAX_DURATION) e.push("The grace period exceeds the 3650-day maximum.");
  if (t.challengePeriod > MAX_DURATION) e.push("The challenge period exceeds the 3650-day maximum.");
  return e;
}
