import { describe, expect, it } from "vitest";
import { describeError, isUserRejection, messageForContractError } from "./errors";

describe("describeError", () => {
  it("treats a wallet rejection as a calm message and not as a failure", () => {
    expect(describeError({ code: "ACTION_REJECTED" })).toContain("rejected");
    expect(isUserRejection({ code: "ACTION_REJECTED" })).toBe(true);
    expect(isUserRejection({ info: { error: { code: 4001 } } })).toBe(true);
    expect(isUserRejection(new Error("boom"))).toBe(false);
  });

  it("explains custom contract errors in plain language", () => {
    expect(describeError({ revert: { name: "NotOwner", args: [] } })).toContain("Only the vault owner");
    expect(describeError({ revert: { name: "AllocationNotComplete", args: [9000n] } })).toContain("100%");
    expect(describeError({ revert: { name: "InsufficientGas", args: [] } })).toContain("Nothing was recorded");
  });

  it("names the stage when the contract says the stage is wrong", () => {
    expect(describeError({ revert: { name: "WrongStage", args: [2n] } })).toContain("Grace period");
    expect(describeError({ revert: { name: "WrongStage", args: [6n] } })).toContain("Executed");
  });

  it("never hides an error it does not know", () => {
    expect(messageForContractError("SomethingNew")).toContain("SomethingNew");
  });

  it("explains common wallet and network failures", () => {
    expect(describeError({ code: "INSUFFICIENT_FUNDS" })).toContain("enough ETH");
    expect(describeError({ code: "NETWORK_ERROR" })).toContain("network");
    expect(describeError({ code: "TRANSACTION_REPLACED" })).toContain("replaced");
  });

  it("looks inside nested errors and falls back to the original message", () => {
    expect(describeError({ error: { revert: { name: "NotGuardian", args: [] } } })).toContain("guardian");
    expect(describeError(new Error("plain failure"))).toBe("plain failure");
    expect(describeError(undefined)).toBe("Something went wrong.");
  });
});
