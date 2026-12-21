import { describe, expect, it } from "vitest";
import { KNOWN_LIMITATIONS, securityWarnings, type WarningInput } from "./warnings";
import { STAGE } from "./stage";

const healthy: WarningInput = {
  verified: true, profile: "PRODUCTION", stage: STAGE.ACTIVE, executed: false,
  beneficiaryBps: [5000, 5000],
  tokens: [],
};
const titles = (i: Partial<WarningInput>) => securityWarnings({ ...healthy, ...i }).map((w) => w.title);

describe("securityWarnings", () => {
  it("has nothing to say about a healthy active vault", () => {
    expect(securityWarnings(healthy)).toEqual([]);
  });

  it("flags unrecognised and demo vaults", () => {
    expect(titles({ verified: false })).toContain("Unrecognised vault");
    expect(titles({ profile: "DEMO" })).toContain("Demo vault");
  });

  it("flags missing or invalid beneficiaries", () => {
    expect(titles({ beneficiaryBps: [] })).toContain("No beneficiaries");
    expect(securityWarnings({ ...healthy, beneficiaryBps: [5000, 4000] }).find((w) => w.title.includes("100%"))?.level).toBe("critical");
  });

  it("raises the right alert for each stage", () => {
    expect(titles({ stage: STAGE.WARNING })).toContain("Check-in due soon");
    expect(titles({ stage: STAGE.GRACE_PERIOD })).toContain("Check-in deadline missed");
    expect(titles({ stage: STAGE.CLAIMABLE })).toContain("Vault is claimable");
    expect(titles({ stage: STAGE.EXECUTED, executed: true })).toContain("Vault executed");
  });

  it("publishes honest limitations", () => {
    expect(KNOWN_LIMITATIONS.some((l) => l.includes("not proof of death"))).toBe(true);
    expect(KNOWN_LIMITATIONS.some((l) => l.includes("not been independently audited"))).toBe(true);
  });
});
