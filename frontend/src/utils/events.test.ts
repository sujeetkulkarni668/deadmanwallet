import { describe, expect, it } from "vitest";
import { SECURITY_EVENTS, categoryOf, describeEvent } from "./events";

const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";
const ZERO = "0x0000000000000000000000000000000000000000";

describe("categoryOf", () => {
  it("groups events the way the history page filters them", () => {
    expect(categoryOf("Deposited")).toBe("deposit");
    expect(categoryOf("Withdrawn")).toBe("withdrawal");
    expect(categoryOf("CheckedIn")).toBe("check-in");
    expect(categoryOf("InheritanceCancelled")).toBe("check-in");
    expect(categoryOf("GuardianApproved")).toBe("guardian");
    expect(categoryOf("Finalized")).toBe("execution");
    expect(categoryOf("Claimed")).toBe("execution");
    expect(categoryOf("TimingsSet")).toBe("configuration");
    expect(categoryOf("Mystery")).toBe("other");
  });
});

describe("describeEvent", () => {
  it("explains check-ins and cancellations", () => {
    expect(describeEvent({ name: "CheckedIn", args: {} })).toContain("guardian votes were reset");
    expect(describeEvent({ name: "InheritanceCancelled", args: { fromStage: "4" } })).toContain("final challenge");
  });

  it("describes ETH and token movements", () => {
    expect(describeEvent({ name: "Deposited", args: { asset: ZERO, from: A, amount: "1" } })).toContain("ETH deposited");
    expect(describeEvent({ name: "Withdrawn", args: { asset: B, to: A, amount: "1" } })).toContain("token 0x2222");
  });

  it("reports guardian progress and quorum", () => {
    expect(describeEvent({ name: "GuardianApproved", args: { guardian: A, approvals: "1" } })).toContain("1 approval this");
    expect(describeEvent({ name: "GuardianApproved", args: { guardian: A, approvals: "2" } })).toContain("2 approvals");
    expect(describeEvent({ name: "QuorumReached", args: {} })).toContain("final challenge");
    expect(describeEvent({ name: "GuardiansSet", args: { members: [A, B, A], newThreshold: "2" } })).toContain("3 guardians, 2 approvals");
    expect(describeEvent({ name: "GuardiansSet", args: { members: [], newThreshold: "0" } })).toContain("cleared");
  });

  it("states that finalization cannot be undone and flags failed token snapshots", () => {
    expect(describeEvent({ name: "Finalized", args: {} })).toContain("cannot be undone");
    expect(describeEvent({ name: "TokenSnapshot", args: { token: A, status: "2" } })).toContain("permanently excluded");
    expect(describeEvent({ name: "TokenSnapshot", args: { token: A, status: "1" } })).toContain("recorded");
  });

  it("mentions an alternate claim recipient only when it differs", () => {
    expect(describeEvent({ name: "Claimed", args: { beneficiary: A, recipient: A, asset: ZERO } })).not.toContain(" to ");
    expect(describeEvent({ name: "Claimed", args: { beneficiary: A, recipient: B, asset: ZERO } })).toContain("to 0x2222");
  });

  it("uses stage names for stage changes and falls back to the event name", () => {
    expect(describeEvent({ name: "StageAdvanced", args: { from: "0", to: "1" } })).toContain("from Active to Warning");
    expect(describeEvent({ name: "Unknown", args: {} })).toBe("Unknown");
  });

  it("marks the events a security review cares about", () => {
    expect(SECURITY_EVENTS.has("GuardiansSet")).toBe(true);
    expect(SECURITY_EVENTS.has("Deposited")).toBe(false);
  });
});
