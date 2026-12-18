/** Dependency-free formatting and parsing helpers. Amounts are bigint base units; nothing here rounds money silently. */

export const DAY = 86_400;

export function shortAddress(address: string, head = 6, tail = 4): string {
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const isAddressLike = (v: string): boolean => /^0x[0-9a-fA-F]{40}$/.test(v);
export const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** "29d 4h", "2h 5m", "45s". Uses at most two units. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s === 0) return "0s";
  const units: [string, number][] = [["d", 86_400], ["h", 3_600], ["m", 60], ["s", 1]];
  const parts: string[] = [];
  let rest = s;
  for (const [label, size] of units) {
    const n = Math.floor(rest / size);
    if (n > 0) {
      parts.push(`${n}${label}`);
      rest -= n * size;
    }
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}

export function formatDateTime(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "—";
  return new Date(unixSeconds * 1000).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

/** Formats base units with `decimals`, trimming trailing zeros and capping fractional digits (truncating, never rounding up). */
export function formatUnitsStr(amount: bigint, decimals: number, maxFraction = 6): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  let frac = (abs % base).toString().padStart(decimals, "0");
  frac = frac.slice(0, maxFraction).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""}`;
}

/** Parses a decimal string into base units. Returns null for anything that is not an exact, non-negative amount. */
export function parseUnitsStr(text: string, decimals: number): bigint | null {
  const t = text.trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > decimals) return null;
  return BigInt(m[1]! + frac.padEnd(decimals, "0"));
}

/** 5000 -> "50%", 3333 -> "33.33%". */
export function bpsToPercent(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = String(bps % 100).padStart(2, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""}%`;
}

/** "50" -> 5000, "33.33" -> 3333. At most two decimals; returns null if invalid or below one basis point. */
export function percentToBps(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return bps >= 1 && bps <= 10_000 ? bps : null;
}

/** Splits an amount by basis points the same way the contract does: floor(amount * bps / 10000). */
export function shareOf(amount: bigint, bps: number): bigint {
  return (amount * BigInt(bps)) / 10_000n;
}
