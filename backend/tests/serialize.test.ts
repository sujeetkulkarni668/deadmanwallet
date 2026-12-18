import { describe, expect, it } from "vitest";
import { Interface } from "ethers";
import { argsToJson, toJson } from "../src/indexer/serialize.js";

describe("toJson", () => {
  it("turns bigints into decimal strings, including inside arrays", () => {
    expect(toJson(10n ** 30n)).toBe("1000000000000000000000000000000");
    expect(toJson([1n, 2n])).toEqual(["1", "2"]);
  });

  it("decodes a real event with a named tuple, an address array and a uint256 into JSON-safe values", () => {
    const iface = new Interface([
      "event Sample(address indexed who, uint256 amount, address[] list, tuple(uint64 a, uint64 b) pair)",
    ]);
    const who = "0x1111111111111111111111111111111111111111";
    const other = "0x2222222222222222222222222222222222222222";
    const encoded = iface.encodeEventLog("Sample", [who, 2n ** 200n, [who, other], [5n, 6n]]);
    const parsed = iface.parseLog({ topics: encoded.topics, data: encoded.data })!;
    const json = argsToJson(parsed);

    expect(json.who).toBe(who);
    expect(json.amount).toBe((2n ** 200n).toString());
    expect(json.list).toEqual([who, other]);
    expect(json.pair).toEqual({ a: "5", b: "6" });
    expect(() => JSON.stringify(json)).not.toThrow();
  });
});
