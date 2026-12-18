import { describe, expect, it } from "vitest";
import { KNOWN_LIMITATIONS, securityWarnings, type WarningInput } from "./warnings";
import { STAGE } from "./stage";

const healthy: WarningInput = {
  verified: true, profile: "PRODUCTION", stage: STAGE.ACTIVE, executed: false,
  beneficiaryBps: [5000, 3000, 2000], guardianCount: 3, guardianConfigValid: true,
  tokens: [{ symbol: "TKA", allowlisted: true, status: 0 }],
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

  it("explains missing beneficiaries and guardians in terms of consequences", () => {
    const b = securityWarnings({ ...healthy, beneficiaryBps: [] }).find((w) => w.title === "No beneficiaries");
    expect(b?.detail).toContain("cannot be finalized");
    const g = securityWarnings({ ...healthy, guardianCount: 0 }).find((w) => w.title === "No guardians");
    expect(g?.detail).toContain("never become claimable");
  });

  it("flags an allocation that does not total 100% and an invalid guardian set as critical", () => {
    expect(securityWarnings({ ...healthy, beneficiaryBps: [5000, 4000] }).find((w) => w.title.includes("100%"))?.level).toBe("critical");
    expect(securityWarnings({ ...healthy, guardianConfigValid: false }).find((w) => w.title.includes("guardian configuration"))?.level).toBe("critical");
  });

  it("flags failed token snapshots by symbol", () => {
    const w = securityWarnings({ ...healthy, stage: STAGE.EXECUTED, executed: true, tokens: [{ symbol: "BAD", allowlisted: true, status: 2 }] });
    expect(w.find((x) => x.title === "BAD failed its snapshot")?.level).toBe("critical");
  });

  it("notes when only ETH is accounted for", () => {
    expect(titles({ tokens: [] })).toContain("Only ETH is accounted for");
  });

  it("raises the right alert for each stage", () => {
    expect(titles({ stage: STAGE.WARNING })).toContain("Check-in due soon");
    expect(titles({ stage: STAGE.GRACE_PERIOD })).toContain("Check-in deadline missed");
    expect(titles({ stage: STAGE.GUARDIAN_REVIEW })).toContain("Guardian review is open");
    expect(titles({ stage: STAGE.FINAL_CHALLENGE })).toContain("Final challenge in progress");
    const c = securityWarnings({ ...healthy, stage: STAGE.CLAIMABLE }).find((w) => w.title.includes("finalized by anyone"));
    expect(c?.detail).toContain("cannot be undone");
    expect(titles({ stage: STAGE.EXECUTED, executed: true })).toContain("Vault executed");
  });

  it("publishes the honest limitations", () => {
    expect(KNOWN_LIMITATIONS.some((l) => l.includes("not proof of death"))).toBe(true);
    expect(KNOWN_LIMITATIONS.some((l) => l.includes("not been independently audited"))).toBe(true);
    expect(KNOWN_LIMITATIONS.some((l) => l.includes("cannot recover"))).toBe(true);
  });
});
