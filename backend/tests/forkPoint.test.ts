import { describe, expect, it } from "vitest";
import { findForkPoint } from "../src/indexer/forkPoint.js";

const stored = (...pairs: [number, string][]) => pairs.map(([number, hash]) => ({ number, hash }));
const chain = (m: Record<number, string>) => async (n: number) => m[n] ?? null;

describe("findForkPoint", () => {
  it("reports no reorg when the highest stored block still matches", async () => {
    const r = await findForkPoint(stored([12, "0xc"], [11, "0xb"], [10, "0xa"]), chain({ 12: "0xC", 11: "0xb", 10: "0xa" }));
    expect(r).toEqual({ reorged: false, forkPoint: 12 });
  });

  it("finds the highest block that still matches after a shallow reorg", async () => {
    const r = await findForkPoint(stored([12, "0xc"], [11, "0xb"], [10, "0xa"]), chain({ 12: "0xc2", 11: "0xb2", 10: "0xa" }));
    expect(r).toEqual({ reorged: true, forkPoint: 10 });
  });

  it("reports an unknown fork point when no retained block matches", async () => {
    const r = await findForkPoint(stored([12, "0xc"], [11, "0xb"]), chain({ 12: "0x1", 11: "0x2" }));
    expect(r).toEqual({ reorged: true, forkPoint: null });
  });

  it("treats a block the node no longer knows as a mismatch", async () => {
    const r = await findForkPoint(stored([12, "0xc"], [11, "0xb"]), chain({ 11: "0xb" }));
    expect(r).toEqual({ reorged: true, forkPoint: 11 });
  });

  it("does nothing with an empty store", async () => {
    expect(await findForkPoint([], chain({}))).toEqual({ reorged: false, forkPoint: null });
  });
});
