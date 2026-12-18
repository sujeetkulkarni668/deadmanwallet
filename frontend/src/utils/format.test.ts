import { describe, expect, it } from "vitest";
import { bpsToPercent, formatDateTime, formatDuration, formatUnitsStr, parseUnitsStr, percentToBps, shareOf, shortAddress } from "./format";

describe("formatting", () => {
  it("shortens addresses", () => {
    expect(shortAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
    expect(shortAddress("0x12")).toBe("0x12");
  });

  it("formats durations with at most two units", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(-5)).toBe("0s");
    expect(formatDuration(59)).toBe("59s");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(90_061)).toBe("1d 1h");
    expect(formatDuration(2 * 86_400 + 5 * 3_600 + 10)).toBe("2d 5h");
  });

  it("formats dates in UTC and tolerates missing values", () => {
    expect(formatDateTime(1_800_000_000)).toBe("2027-01-15 08:00:00 UTC");
    expect(formatDateTime(0)).toBe("—");
  });
});

describe("amounts", () => {
  it("formats base units, truncating (never rounding up) and trimming zeros", () => {
    expect(formatUnitsStr(1_500_000_000_000_000_000n, 18)).toBe("1.5");
    expect(formatUnitsStr(1_234_567n, 6)).toBe("1.234567");
    expect(formatUnitsStr(1n, 18)).toBe("0"); // dust below the display precision
    expect(formatUnitsStr(1n, 18, 18)).toBe("0.000000000000000001");
    expect(formatUnitsStr(-1_500_000n, 6)).toBe("-1.5");
    expect(formatUnitsStr(2_000_000n, 6)).toBe("2");
  });

  it("parses decimal strings exactly and rejects anything ambiguous", () => {
    expect(parseUnitsStr("1.5", 18)).toBe(1_500_000_000_000_000_000n);
    expect(parseUnitsStr("0.000001", 6)).toBe(1n);
    expect(parseUnitsStr(" 2 ", 6)).toBe(2_000_000n);
    expect(parseUnitsStr("1.1234567", 6)).toBeNull(); // more decimals than the token has
    expect(parseUnitsStr("-1", 18)).toBeNull();
    expect(parseUnitsStr("1.", 18)).toBeNull();
    expect(parseUnitsStr(".5", 18)).toBeNull();
    expect(parseUnitsStr("abc", 18)).toBeNull();
    expect(parseUnitsStr("", 18)).toBeNull();
  });
});

describe("basis points", () => {
  it("renders percentages", () => {
    expect(bpsToPercent(5000)).toBe("50%");
    expect(bpsToPercent(3333)).toBe("33.33%");
    expect(bpsToPercent(150)).toBe("1.5%");
    expect(bpsToPercent(1)).toBe("0.01%");
    expect(bpsToPercent(10_000)).toBe("100%");
  });

  it("parses percentages with at most two decimals and at least one basis point", () => {
    expect(percentToBps("50")).toBe(5000);
    expect(percentToBps("33.33")).toBe(3333);
    expect(percentToBps("33.3")).toBe(3330);
    expect(percentToBps("0.01")).toBe(1);
    expect(percentToBps("100")).toBe(10_000);
    expect(percentToBps("0")).toBeNull();
    expect(percentToBps("100.01")).toBeNull();
    expect(percentToBps("1.234")).toBeNull();
    expect(percentToBps("5.")).toBeNull();
    expect(percentToBps("abc")).toBeNull();
  });

  it("splits amounts the same way the contract does (floor)", () => {
    expect(shareOf(10n ** 18n, 3333)).toBe(333_300_000_000_000_000n);
    expect(shareOf(100n, 3333)).toBe(33n);
    expect(shareOf(100n, 3334)).toBe(33n);
    expect(shareOf(5000n, 1)).toBe(0n);
  });
});
