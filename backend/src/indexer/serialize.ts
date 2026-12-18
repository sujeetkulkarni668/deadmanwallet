import { Result, type LogDescription } from "ethers";

/** Converts decoded event values to JSON-safe values: bigint becomes a decimal string, named tuples become objects. */
export function toJson(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Result) {
    let named: Record<string, unknown> | null = null;
    try {
      named = value.toObject();
    } catch {
      named = null; // unnamed members (for example address[]) cannot be turned into an object
    }
    if (named) return Object.fromEntries(Object.entries(named).map(([k, v]) => [k, toJson(v)]));
    return value.toArray().map(toJson);
  }
  if (Array.isArray(value)) return value.map(toJson);
  return value;
}

export function argsToJson(parsed: LogDescription): Record<string, unknown> {
  return Object.fromEntries(parsed.fragment.inputs.map((input, i) => [input.name, toJson(parsed.args[i])]));
}
